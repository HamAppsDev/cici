// Who is working on which project. There is no list in the code: every Discord role named "Project: ..." is a
// project, and holding the role is the only record of who works on it. People change theirs with "Edit my projects"
// in 📌・whos-on-what or /project. Officers add and remove projects with /project-add and /project-remove, and can
// add or remove anyone with /project. The always-on bot (bot/index.mjs) redraws the board when any of this changes.

import { modLog, opt, type CommandInteraction } from './commands'
import { cfg, discord } from './shared'

const PREFIX = 'Project: ' // same in bot/index.mjs
const MAX_PROJECTS = 25 // Discord's limit for one menu and one embed

export interface Project {
  id: string // the role
  name: string
}

/** Letters and digits only, so "🍽️ HamEats", "hameats" and "🍽️・hameats" all match. */
const slug = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')

/** Every project, oldest first. */
export async function projects(): Promise<Project[]> {
  const roles = await discord<{ id: string; name: string; managed: boolean }[]>('GET', `/guilds/${cfg.guildId}/roles`)
  return roles
    .filter((r) => r.name.startsWith(PREFIX) && !r.managed)
    .map((r) => ({ id: r.id, name: r.name.slice(PREFIX.length) }))
    .sort((a, b) => (BigInt(a.id) < BigInt(b.id) ? -1 : 1))
}

export const find = (all: Project[], typed: string) => all.find((p) => p.id === typed) ?? all.find((p) => slug(p.name) === slug(typed))
const rolePath = (userId: string, roleId: string) => `/guilds/${cfg.guildId}/members/${userId}/roles/${roleId}`
const isOfficer = (i: CommandInteraction) => i.member.roles.includes(cfg.officerRoleId)

/** The private menu behind "Edit my projects", with the person's current projects already ticked. */
export async function projectMenu(roles: string[]): Promise<unknown[] | undefined> {
  const options = (await projects()).slice(0, MAX_PROJECTS).map((p) => ({ label: p.name, value: p.id, default: roles.includes(p.id) }))
  if (!options.length) return undefined
  return [
    { type: 1, components: [{ type: 3, custom_id: 'projects', placeholder: "Pick what you're working on", min_values: 0, max_values: options.length, options }] },
  ]
}

/** Saves the menu: exactly the picked projects, nothing else. Only real project roles can be given out. */
export async function saveProjects(userId: string, roles: string[], values: string[]): Promise<string> {
  const all = await projects()
  await Promise.all(
    all
      .filter((p) => values.includes(p.id) !== roles.includes(p.id))
      .map((p) => discord(values.includes(p.id) ? 'PUT' : 'DELETE', rolePath(userId, p.id), undefined, 'Edited their projects')),
  )
  const now = all.filter((p) => values.includes(p.id)).map((p) => `• ${p.name}`)
  return now.length ? `Saved! You're working on:\n${now.join('\n')}` : "Saved. You're not on any project right now."
}

/** Suggestions while someone types the "project" option. */
export async function suggestProjects(typed: string) {
  const all = await projects()
  return all.filter((p) => slug(p.name).includes(slug(typed))).slice(0, 25).map((p) => ({ name: p.name, value: p.id }))
}

/** /project project action [member] */
export async function projectCommand(i: CommandInteraction): Promise<object> {
  const project = find(await projects(), opt(i, 'project')!)
  if (!project) return { content: `I don't know that project. See the list in <#${cfg.boardChannelId}>.` }
  const me = i.member.user.id
  const target = opt(i, 'member') ?? me
  if (target !== me && !isOfficer(i)) return { content: 'Only officers can change someone else\'s projects. Leave "member" empty to change yours.' }
  const join = opt(i, 'action') === 'join'
  if (join && target !== me) {
    const m = await discord<{ roles: string[]; user: { bot?: boolean } }>('GET', `/guilds/${cfg.guildId}/members/${target}`)
    if (m.user.bot || !m.roles.includes(cfg.memberRoleId)) return { content: `<@${target}> has to verify before joining a project.` }
  }
  await discord(join ? 'PUT' : 'DELETE', rolePath(target, project.id), undefined, `/project by ${i.member.user.username}`)
  const subject = target === me ? "You're" : `<@${target}> is`
  return { content: `${subject} ${join ? 'now on' : 'off'} **${project.name}**. See everyone in <#${cfg.boardChannelId}>.` }
}

/** /project-add name (officers) */
export async function addProject(i: CommandInteraction): Promise<object> {
  if (!isOfficer(i)) return { content: 'Only officers can add projects.' }
  const name = opt(i, 'name')!.replace(/\p{Extended_Pictographic}|\p{Regional_Indicator}|[\u{1F3FB}-\u{1F3FF}\uFE0F\u200D\u20E3@<>`*_~|\\\n]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 60)
  if (!slug(name)) return { content: 'Give the project a name with letters or numbers in it.' }
  const all = await projects()
  const same = find(all, name)
  if (same) return { content: `**${same.name}** is already on the list.` }
  if (all.length >= MAX_PROJECTS) return { content: `The list is full (${MAX_PROJECTS} projects). Remove one first with \`/project-remove\`.` }
  await discord('POST', `/guilds/${cfg.guildId}/roles`, { name: PREFIX + name, permissions: '0', hoist: false, mentionable: false }, `/project-add by ${i.member.user.username}`)
  await modLog('📌 Project added', `**${name}** by <@${i.member.user.id}>`, 0x5bc0de)
  return { content: `Added **${name}** to <#${cfg.boardChannelId}>. People can join it there now.` }
}

/** /project-remove project (officers). Any channel for it stays. */
export async function removeProject(i: CommandInteraction): Promise<object> {
  if (!isOfficer(i)) return { content: 'Only officers can remove projects.' }
  const project = find(await projects(), opt(i, 'project')!)
  if (!project) return { content: `I don't know that project. See the list in <#${cfg.boardChannelId}>.` }
  // Deleting the role forgets who was on it, so write that down first.
  const members = await discord<{ user: { id: string }; roles: string[] }[]>('GET', `/guilds/${cfg.guildId}/members?limit=1000`)
  const people = members.filter((m) => m.roles.includes(project.id)).map((m) => `<@${m.user.id}>`)
  await modLog('📌 Project removed', `**${project.name}** by <@${i.member.user.id}>\n**Was working on it:** ${people.join(' ') || 'nobody'}`, 0x5bc0de)
  await discord('DELETE', `/guilds/${cfg.guildId}/roles/${project.id}`, undefined, `/project-remove by ${i.member.user.username}`)
  return { content: `Removed **${project.name}** from the list. If it has a channel, that's still there. Who was on it is saved in <#${cfg.modLogChannelId}>.` }
}
