// Finishes slow /commands (status, menu, officers, idea, issue, request, ask, warn, dm, timeout, purge)
// /meet polls (src/meet.ts), and the officers' "Send to GitHub" button on /issue posts (src/github-issues.ts).
// src/verify.ts answers Discord within its 3-second limit ("Cici is thinking…") and starts this
// Lambda in the background with the interaction; this edits that reply with the real answer.

import { slow, type CommandInteraction } from './commands'
import { isMeetClick, postMeet, redraw, scheduleMeet, startMeet, type MeetClick } from './meet'
import { sendIssueToGithub, type ButtonInteraction } from './github-issues'

export async function handler(event: CommandInteraction | ButtonInteraction | MeetClick | { type: 'meet-redraw'; id: string }) {
  if (event.type === 'meet-redraw') await redraw(event.id)
  else if (event.type === 3 && isMeetClick((event as MeetClick).data?.custom_id)) await ((event as MeetClick).data.custom_id.startsWith('meet:post:') ? postMeet : scheduleMeet)(event as MeetClick)
  else if (event.type === 3) await sendIssueToGithub(event as ButtonInteraction)
  else if (event.data.name === 'meet') await startMeet(event)
  else await slow(event)
}
