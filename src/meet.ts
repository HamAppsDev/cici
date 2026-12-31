// /meet: find the time that works for the most people.
//   1. /meet privately asks which days to use (next two weeks), then posts the poll.
//   2. "Add my availability" gives each person their own link to a sign-up grid (src/meet-page.ts).
//   3. The poll shows the best times, who can't make each one, and (for a project) who hasn't answered.
//   4. For the organizer and officers, the same button also privately offers "Pick the final time"; Cici makes
//      the Discord event.
//      The always-on bot then posts its usual reminder an hour before.
// Clicks are answered in src/verify.ts within Discord's 3 seconds; posting, redrawing and making the event happen
// in the Followup Lambda. Answers live in the Meets table, one item per person so people answering at the same
// moment can't overwrite each other, and delete themselves a week after the last day.

import { DynamoDBClient } from '@aws-sdk/client-dynamodb'
import { DynamoDBDocumentClient, PutCommand, QueryCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb'
import { opt, type CommandInteraction } from './commands'
import { gridPage } from './meet-page'
import { find, projects } from './projects'
import { cfg, discord, seal, unseal } from './shared'
import { page, type UrlEvent, type UrlResult } from './web'

const db = DynamoDBDocumentClient.from(new DynamoDBClient({}))
const TableName = process.env.MEETS_TABLE ?? ''
const ZONE = 'America/New_York'
const DAY = 86_400
const AHEAD = 14 // days the organizer can choose from
const LINK_HOURS = 24

export interface Meta {
  title: string
  organizer: string
  project?: string
  /** people on the project when the poll started */
  asked: string[]
  /** start of every slot (Unix seconds), one list per day */
  days: number[][]
  /** first row of the grid, and rows per day (minutes after midnight, count) */
  from: number
  rows: number
  /** minutes per slot, and minutes the meeting takes */
  step: number
  length: number
  place?: string
  expire: number
  channelId?: string
  messageId?: string
  /** 'closed' is only on polls from before the Close button was removed */
  status?: 'closed' | 'scheduled'
  time?: number
  eventUrl?: string
}
export interface Answer {
  id: string
  name?: string
  free: Set<number>
}
/** What the organizer asked for, before they've picked days. */
interface Draft {
  title: string
  project?: string
  asked: string[]
  place?: string
  ping: boolean
  from: number
  to: number
  length: number
  channelId: string
  dates: string[]
}
export interface MeetClick {
  type: 3
  application_id: string
  token: string
  data: { custom_id: string; values?: string[] }
  member: { user: { id: string; username?: string; global_name?: string }; roles: string[]; nick?: string }
}

// ---------- Times (always Eastern, for everyone, and labeled EST or EDT) ----------
const parts = (ms: number) =>
  Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone: ZONE, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' })
      .formatToParts(ms)
      .map((p) => [p.type, Number(p.value)]),
  )
/** Unix seconds of a wall-clock time at Hamilton, correct across daylight saving changes. */
export function campusTime(y: number, m: number, d: number, minutes: number): number {
  const want = Date.UTC(y, m - 1, d, 0, minutes)
  let t = want
  for (let n = 0; n < 2; n++) {
    const p = parts(t)
    t += want - Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute)
  }
  return t / 1000
}
const clock = (s: number) => new Intl.DateTimeFormat('en-US', { timeZone: ZONE, hour: 'numeric', minute: '2-digit' }).format(s * 1000)
/** "EST" or "EDT", whichever applies on that date. */
const zone = (s: number) =>
  new Intl.DateTimeFormat('en-US', { timeZone: ZONE, timeZoneName: 'short' }).formatToParts(s * 1000).find((p) => p.type === 'timeZoneName')!.value
const full = (s: number) => `${dayName(s)}, ${clock(s)} ${zone(s)}`
const dayName = (s: number) => new Intl.DateTimeFormat('en-US', { timeZone: ZONE, weekday: 'short', month: 'short', day: 'numeric' }).format(s * 1000)

/** Hours and length from the command, or what's wrong with them. */
export function hours(i: CommandInteraction): { from: number; to: number; length: number } | { problem: string } {
  const from = opt<number>(i, 'from') ?? 9
  const to = opt<number>(i, 'to') ?? 22
  const length = opt<number>(i, 'length') ?? 60
  if (to <= from) return { problem: '"to" has to be later than "from".' }
  if ((to - from) * 60 < length) return { problem: 'The meeting is longer than the hours you gave. Widen "from" and "to".' }
  return { from, to, length }
}
const stepFor = (length: number) => (length % 60 ? 30 : 60)

/** The slots of one date (YYYY-MM-DD) that haven't started yet. */
export function slotsOf(date: string, h: { from: number; to: number; length: number }, now = Date.now()): number[] {
  const [y, m, d] = date.split('-').map(Number)
  const out: number[] = []
  for (let min = h.from * 60; min < h.to * 60; min += stepFor(h.length)) {
    const t = campusTime(y, m, d, min)
    if (t * 1000 > now) out.push(t)
  }
  return out
}
/** Dates the organizer can choose: the next two weeks, minus today once it's too late. weekday: 0 = Sunday. */
export function dateChoices(h: { from: number; to: number; length: number }, now = Date.now()) {
  const t = parts(now)
  return Array.from({ length: AHEAD }, (_, n) => new Date(Date.UTC(t.year, t.month - 1, t.day + n)))
    .map((d, n) => ({ date: d.toISOString().slice(0, 10), weekday: d.getUTCDay(), label: dayName(campusTime(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), 720)), ahead: n }))
    .filter((c) => slotsOf(c.date, h, now).length * stepFor(h.length) >= h.length)
}
/** Monday to Friday of next week. */
export function nextWeek(h: { from: number; to: number; length: number }, now = Date.now()): string[] {
  const all = dateChoices(h, now)
  const monday = all.findIndex((c) => c.weekday === 1 && c.ahead > 0)
  return all.slice(monday, monday + 5).map((c) => c.date)
}

export interface Option {
  time: number
  free: string[]
  missing: string[]
}
/** Every possible start, best first: most people free, then soonest. */
export function rank(meta: Meta, answers: Answer[], now = Date.now()): Option[] {
  const need = meta.length / meta.step
  const out: Option[] = []
  for (const slots of meta.days)
    for (let n = 0; n + need <= slots.length; n++) {
      if (slots[n] * 1000 <= now) continue
      const span = slots.slice(n, n + need)
      const free = answers.filter((a) => span.every((s) => a.free.has(s))).map((a) => a.id)
      if (free.length) out.push({ time: slots[n], free, missing: answers.filter((a) => !free.includes(a.id)).map((a) => a.id) })
    }
  return out.sort((a, b) => b.free.length - a.free.length || a.time - b.time)
}

const people = (ids: string[], most = 10) => ids.slice(0, most).map((id) => `<@${id}>`).join(' ') + (ids.length > most ? ` and ${ids.length - most} more` : '')
const minutes = (n: number) => (n % 60 ? (n > 60 ? `${Math.floor(n / 60)} h ${n % 60} min` : `${n} min`) : `${n / 60} hour${n > 60 ? 's' : ''}`)

/** The public poll. */
export function pollMessage(id: string, meta: Meta, answers: Answer[], now = Date.now()) {
  const lines = [`${minutes(meta.length)}${meta.project ? ` · ${meta.project}` : ''}${meta.place ? ` · ${meta.place}` : ''} · asked by <@${meta.organizer}>`]
  const fields: { name: string; value: string }[] = []
  if (meta.status === 'scheduled') lines.push('', `**Scheduled for ${full(meta.time!)}** (<t:${meta.time}:R>)`, meta.eventUrl ?? '')
  else {
    if (meta.status === 'closed') lines.push('', 'This poll is closed.')
    else lines.push('', "Click **Add my availability** and mark every time you're free.", `All times are Eastern (${zone(meta.days[0][0])}). <@${meta.organizer}> picks the final time.`)
    const best = rank(meta, answers, now).slice(0, 3)
    if (best.length)
      fields.push({
        name: 'Best times so far',
        value: best
          .map((b, n) => `${n + 1}. ${full(b.time)}: **${b.free.length} of ${answers.length}** free${b.missing.length ? `, missing ${people(b.missing, 5)}` : ''}`)
          .join('\n'),
      })
    else if (answers.length) fields.push({ name: 'Best times so far', value: 'No time works for anyone yet.' })
  }
  const some = answers.filter((a) => a.free.size)
  const none = answers.filter((a) => !a.free.size)
  if (some.length) fields.push({ name: `Added times (${some.length})`, value: people(some.map((a) => a.id), 30) })
  if (none.length) fields.push({ name: `Answered, but no times work (${none.length})`, value: people(none.map((a) => a.id), 30) })
  const waiting = meta.asked.filter((u) => !answers.some((a) => a.id === u))
  if (waiting.length && !meta.status) fields.push({ name: `Waiting on (${waiting.length})`, value: people(waiting, 30) })
  const button = (style: number, action: string, label: string) => ({ type: 2, style, custom_id: `meet:${action}:${id}`, label })
  return {
    embeds: [{ color: meta.status === 'scheduled' ? 0x5cb85c : 0xe3c06f, title: meta.title, description: lines.join('\n').trim(), fields }],
    components: meta.status
      ? []
      : [{ type: 1, components: [button(1, 'add', 'Add my availability')] }],
    allowed_mentions: { parse: [] },
  }
}

// ---------- Saved polls ----------
async function load(id: string): Promise<{ meta?: Meta; draft?: Draft; answers: Answer[] }> {
  const res = await db.send(new QueryCommand({ TableName, KeyConditionExpression: 'pk = :p', ExpressionAttributeValues: { ':p': id }, ConsistentRead: true }))
  const items = res.Items ?? []
  return {
    meta: items.find((x) => x.sk === 'meta')?.meta as Meta | undefined,
    draft: items.find((x) => x.sk === 'draft')?.draft as Draft | undefined,
    answers: items
      .filter((x) => x.sk.startsWith('u#'))
      .map((x) => ({ id: x.sk.slice(2), name: x.name, free: new Set<number>(x.free) })),
  }
}
const save = (id: string, user: string, name: string, free: number[], expire: number) =>
  db.send(new PutCommand({ TableName, Item: { pk: id, sk: `u#${user}`, name, free, expire } }))
/** Marks a poll scheduled. False if someone else already did. */
async function finish(id: string, time: number): Promise<boolean> {
  try {
    await db.send(
      new UpdateCommand({
        TableName,
        Key: { pk: id, sk: 'meta' },
        UpdateExpression: 'SET meta.#s = :s, meta.#t = :t',
        ConditionExpression: 'attribute_exists(pk) AND attribute_not_exists(meta.#s)',
        ExpressionAttributeNames: { '#s': 'status', '#t': 'time' },
        ExpressionAttributeValues: { ':s': 'scheduled', ':t': time },
      }),
    )
    return true
  } catch (e) {
    if ((e as Error).name === 'ConditionalCheckFailedException') return false
    throw e
  }
}

const editReply = (i: { application_id: string; token: string }, body: object) =>
  fetch(`https://discord.com/api/v10/webhooks/${i.application_id}/${i.token}/messages/@original`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ allowed_mentions: { parse: [] }, ...body }),
  })

/** Redraws the poll. If an answer arrives meanwhile, draws again so the last edit is never out of date. */
export async function redraw(id: string) {
  let drawn = ''
  for (let n = 0; n < 4; n++) {
    const { meta, answers } = await load(id)
    if (!meta?.messageId) return
    const body = pollMessage(id, meta, answers)
    if (JSON.stringify(body) === drawn) return
    await discord('PATCH', `/channels/${meta.channelId}/messages/${meta.messageId}`, body)
    drawn = JSON.stringify(body)
  }
}

// ---------- /meet: setting it up ----------
const clean = (s?: string) => s?.replace(/\s+/g, ' ').trim()

/** The organizer's private "which days?" menu. */
export function setupMessage(id: string, d: Draft, now = Date.now()) {
  const options = dateChoices(d, now).map((c) => ({ label: c.label, value: c.date, default: d.dates.includes(c.date) }))
  const chosen = options.filter((o) => o.default).map((o) => o.label)
  const at = (h: number) => `${h % 12 || 12} ${h % 24 < 12 ? 'AM' : 'PM'}`
  return {
    content:
      `**${d.title}**: which days could work? Pick as many as you want.\n` +
      `People will be asked about ${at(d.from)} to ${at(d.to)} Eastern time, for a ${minutes(d.length)} meeting.\n` +
      (chosen.length ? `Picked: ${chosen.join(' · ')}` : 'Nothing picked yet.'),
    components: [
      { type: 1, components: [{ type: 3, custom_id: `meet:days:${id}`, placeholder: 'Pick the days', min_values: 1, max_values: options.length, options }] },
      { type: 1, components: [{ type: 2, style: 2, custom_id: `meet:week:${id}`, label: 'All next week (Mon to Fri)' }, { type: 2, style: 3, custom_id: `meet:post:${id}`, label: 'Post the poll', disabled: !chosen.length }] },
    ],
  }
}

/** /meet (Followup Lambda): remember the options and ask which days. */
export async function startMeet(i: CommandInteraction) {
  try {
    const h = hours(i)
    if ('problem' in h) return void (await editReply(i, { content: h.problem })) // already checked in quick()
    const typed = opt(i, 'project')
    const project = typed ? find(await projects(), typed) : undefined
    if (typed && !project) return void (await editReply(i, { content: `I don't know that project. See the list in <#${cfg.boardChannelId}>.` }))
    const asked = project
      ? (await discord<{ user: { id: string; bot?: boolean }; roles: string[] }[]>('GET', `/guilds/${cfg.guildId}/members?limit=1000`))
          .filter((m) => !m.user.bot && m.roles.includes(project.id))
          .map((m) => m.user.id)
      : []
    const place = clean(opt(i, 'place'))
    const draft: Draft = {
      title: clean(opt(i, 'title')) || 'Meeting',
      ...(project ? { project: project.name } : {}),
      asked,
      ...(place ? { place } : {}),
      ping: opt<boolean>(i, 'ping') ?? false,
      ...h,
      channelId: i.channel_id,
      dates: [],
    }
    await db.send(new PutCommand({ TableName, Item: { pk: i.id, sk: 'draft', draft, expire: Math.floor(Date.now() / 1000) + DAY } }))
    await editReply(i, setupMessage(i.id, draft))
  } catch (e) {
    console.error('meet failed', e instanceof Error ? e.message : e)
    await editReply(i, { content: 'Cici tripped over a box. Try again in a minute.' })
  }
}

/** "Post the poll" (Followup Lambda). */
export async function postMeet(i: MeetClick) {
  const id = i.data.custom_id.split(':')[2]
  const done = (content: string) => editReply(i, { content, components: [] })
  const { draft } = await load(id)
  if (!draft) return void (await done('That took too long, so I forgot it. Run `/meet` again.'))
  const days = draft.dates.map((d) => slotsOf(d, draft)).filter((s) => s.length * stepFor(draft.length) >= draft.length)
  if (!days.length) return void (await done('Those days have passed. Run `/meet` again.'))
  const { title, project, asked, place, length } = draft
  const meta: Meta = {
    title,
    organizer: i.member.user.id,
    ...(project ? { project } : {}),
    asked,
    days,
    from: draft.from * 60,
    rows: ((draft.to - draft.from) * 60) / stepFor(length),
    step: stepFor(length),
    length,
    ...(place ? { place } : {}),
    expire: days.at(-1)!.at(-1)! + 7 * DAY,
    channelId: draft.channelId,
  }
  try {
    // Saved first: someone may click the moment the poll appears. Refused if a double click already saved it.
    await db.send(new PutCommand({ TableName, Item: { pk: id, sk: 'meta', meta, expire: meta.expire }, ConditionExpression: 'attribute_not_exists(pk)' }))
  } catch (e) {
    if ((e as Error).name === 'ConditionalCheckFailedException') return
    throw e
  }
  let messageId: string
  try {
    messageId = (await discord<{ id: string }>('POST', `/channels/${meta.channelId}/messages`, pollMessage(id, meta, []))).id
  } catch (e) {
    console.error('meet post failed', e instanceof Error ? e.message : e)
    return void (await done("I can't post in this channel. Run `/meet` in another one."))
  }
  await db.send(new UpdateCommand({ TableName, Key: { pk: id, sk: 'meta' }, UpdateExpression: 'SET meta.messageId = :m', ExpressionAttributeValues: { ':m': messageId } }))
  await redraw(id)
  await done(`Posted: https://discord.com/channels/${cfg.guildId}/${meta.channelId}/${messageId}\nOnce people have answered, click **Add my availability** on the poll to pick the final time.`)
  const ping = asked.filter((u) => u !== meta.organizer).slice(0, 50)
  if (draft.ping && ping.length)
    await discord('POST', `/channels/${meta.channelId}/messages`, {
      content: `${ping.map((u) => `<@${u}>`).join(' ')} when can you make **${title}**? Add your times above.`,
      allowed_mentions: { users: ping },
      message_reference: { message_id: messageId, fail_if_not_exists: false },
    })
}

// ---------- The sign-up grid (https://verify.hamapps.dev/meet) ----------
// "meet" is its own field so these links can't be used as verify links, or the other way round.
interface Link {
  meet: { id: string; user: string; name: string }
  exp: number
}
const badLink = () => page(400, 'That link expired', '<p>Go back to the poll in Discord and click <b>Add my availability</b> again.</p>')

export async function gridGet(event: UrlEvent): Promise<UrlResult> {
  const token = event.queryStringParameters?.t
  const link = await unseal<Link>(token)
  if (!link?.meet) return badLink()
  const { meta, answers } = await load(link.meet.id)
  if (!meta) return badLink()
  if (meta.status) return page(200, meta.status === 'closed' ? 'This poll is closed' : 'This meeting is scheduled', '<p>See the poll in Discord for the details.</p>')
  const now = Date.now()
  const label = (min: number) => `${Math.floor(min / 60) % 12 || 12}${min % 60 ? ':30' : ''} ${min % 1440 < 720 ? 'AM' : 'PM'}`
  const body = gridPage({
    token: token!,
    title: meta.title,
    about: `${minutes(meta.length)}${meta.project ? ` · ${meta.project}` : ''}${meta.place ? ` · ${meta.place}` : ''} · All times are Eastern (${zone(meta.days[0][0])})`,
    rows: Array.from({ length: meta.rows }, (_, n) => label(meta.from + n * meta.step)),
    days: meta.days
      .filter((slots) => slots.some((s) => s * 1000 > now))
      .map((slots) => {
        const byRow = new Map(slots.map((s) => [(parts(s * 1000).hour * 60 + parts(s * 1000).minute - meta.from) / meta.step, s]))
        const [week, date] = dayName(slots[0]).split(', ')
        return { week, date, slots: Array.from({ length: meta.rows }, (_, n) => (byRow.has(n) && byRow.get(n)! * 1000 > now ? byRow.get(n)! : null)) }
      }),
    mine: [...(answers.find((a) => a.id === link.meet.user)?.free ?? [])],
    others: answers.filter((a) => a.id !== link.meet.user).map((a) => ({ name: a.name ?? 'Someone', free: [...a.free] })),
  })
  return { statusCode: 200, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY' }, body }
}

/** Saves one person's whole grid. Returns work for the Followup Lambda. */
export async function gridSave(event: UrlEvent): Promise<{ result: UrlResult; followup?: object }> {
  const answer = (statusCode: number, body: object): UrlResult => ({ statusCode, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }, body: JSON.stringify(body) })
  let sent: { t?: string; free?: unknown }
  try {
    sent = JSON.parse(event.isBase64Encoded ? Buffer.from(event.body ?? '', 'base64').toString() : (event.body ?? ''))
  } catch {
    return { result: answer(400, { error: "That didn't look right." }) }
  }
  const link = typeof sent?.t === 'string' ? await unseal<Link>(sent.t) : null
  if (!link?.meet || !Array.isArray(sent.free)) return { result: answer(400, { error: 'This link expired. Click Add my availability in Discord again.' }) }
  const { id, user, name } = link.meet
  const { meta } = await load(id)
  if (!meta || meta.status) return { result: answer(409, { error: "This poll has ended, so that wasn't saved." }) }
  const ticked = new Set(sent.free)
  await save(id, user, name, meta.days.flat().filter((s) => ticked.has(s)), meta.expire)
  return { result: answer(200, { ok: true }), followup: { type: 'meet-redraw', id } }
}

// ---------- Clicks ----------
export const isMeetClick = (customId?: string) => !!customId?.startsWith('meet:')
const say = (content: string, components: unknown[] = []) => ({ type: 4, data: { content, flags: 64, components, allowed_mentions: { parse: [] } } })

/** Answers a click right away. `followup` is work for the Followup Lambda. */
export async function meetClick(i: MeetClick): Promise<{ response: object; followup?: object }> {
  const [, action, id] = i.data.custom_id.split(':')
  const me = i.member.user.id
  if (!i.member.roles.includes(cfg.memberRoleId)) return { response: say('Verify first in ✅・verify, then you can answer.') }
  const { meta, draft, answers } = await load(id)
  if (['days', 'week', 'post'].includes(action)) {
    // The organizer's private setup menu.
    if (!draft) return { response: { type: 7, data: { content: 'That took too long, so I forgot it. Run `/meet` again.', components: [] } } }
    if (action === 'post') return { response: { type: 7, data: { content: 'Posting…', components: [] } }, followup: i }
    const can = dateChoices(draft).map((c) => c.date)
    draft.dates = action === 'week' ? nextWeek(draft) : can.filter((d) => i.data.values?.includes(d))
    await db.send(new UpdateCommand({ TableName, Key: { pk: id, sk: 'draft' }, UpdateExpression: 'SET draft.dates = :d', ExpressionAttributeValues: { ':d': draft.dates } }))
    return { response: { type: 7, data: setupMessage(id, draft) } }
  }
  if (!meta) return { response: say('That poll is too old, so I threw its answers away. Start a new one with `/meet`.') }
  if (meta.status) return { response: say(`That poll is ${meta.status === 'closed' ? 'closed' : 'already scheduled'}.`) }
  const runsIt = me === meta.organizer || i.member.roles.includes(cfg.officerRoleId)
  const name = i.member.nick || i.member.user.global_name || i.member.user.username || 'Someone'
  if (action === 'add') {
    const t = await seal({ meet: { id, user: me, name }, exp: Date.now() + LINK_HOURS * 3_600_000 })
    const components: unknown[] = [{ type: 1, components: [{ type: 2, style: 5, label: 'Open my grid', url: `${cfg.baseUrl}/meet?t=${t}` }] }]
    let text = "Here's your sign-up grid. Mark every time you're free; it saves by itself. All times are Eastern. This link is just for you."
    if (runsIt) {
      // Only the organizer and officers see this part.
      const options = rank(meta, answers)
        .slice(0, 25)
        .map((b) => ({ label: full(b.time), description: `${b.free.length} of ${answers.length} free`, value: String(b.time) }))
      if (options.length) components.push({ type: 1, components: [{ type: 3, custom_id: `meet:time:${id}`, placeholder: 'Pick the final time', options }] })
      text += options.length
        ? "\n\n**Ready to schedule?** Pick the final time below (best first, Eastern time) and I'll make the Discord event."
        : '\n\nOnce people have answered, click **Add my availability** again to pick the final time.'
    }
    return { response: say(text, components) }
  }

  if (!runsIt) return { response: say(`Only <@${meta.organizer}> or an officer can do that.`) }
  if (action === 'time') return { response: { type: 6 }, followup: i }
  return { response: say("Hmm, I don't know that button.") }
}

/** The organizer picked a time: make the event (Followup Lambda). */
export async function scheduleMeet(i: MeetClick) {
  const id = i.data.custom_id.split(':')[2]
  const done = (content: string) => editReply(i, { content, components: [] })
  const time = Number(i.data.values?.[0])
  const { meta } = await load(id)
  if (!meta || !meta.days.flat().includes(time) || time * 1000 <= Date.now()) return void (await done("That time isn't available any more."))
  if (!(await finish(id, time))) return void (await done('Someone already scheduled this one.'))
  try {
    const event = await discord<{ id: string }>(
      'POST',
      `/guilds/${cfg.guildId}/scheduled-events`,
      {
        name: meta.title.slice(0, 100),
        privacy_level: 2,
        scheduled_start_time: new Date(time * 1000).toISOString(),
        scheduled_end_time: new Date((time + meta.length * 60) * 1000).toISOString(),
        ...(meta.place ? { entity_type: 3, entity_metadata: { location: meta.place } } : { entity_type: 2, channel_id: cfg.meetingChannelId }),
      },
      '/meet',
    )
    const eventUrl = `https://discord.com/events/${cfg.guildId}/${event.id}`
    await db.send(new UpdateCommand({ TableName, Key: { pk: id, sk: 'meta' }, UpdateExpression: 'SET meta.eventUrl = :u', ExpressionAttributeValues: { ':u': eventUrl } }))
    await redraw(id)
    await done(`Scheduled for ${full(time)}: ${eventUrl}`)
  } catch (e) {
    // Reopen the poll so they can try again.
    console.error('meet event failed', e instanceof Error ? e.message : e)
    await db.send(new UpdateCommand({ TableName, Key: { pk: id, sk: 'meta' }, UpdateExpression: 'REMOVE meta.#s, meta.#t', ExpressionAttributeNames: { '#s': 'status', '#t': 'time' } }))
    await redraw(id).catch(() => {})
    await done("I couldn't make the event. Click **Add my availability** to pick a time again, or ask an officer.")
  }
}
