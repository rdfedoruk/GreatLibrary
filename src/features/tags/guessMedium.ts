/**
 * The medium a link obviously is, judged from its address alone, or null
 * when the address doesn't say. Names match the Medium tags in the database.
 */
export function guessMedium(url: string): string | null {
  let host: string
  try {
    host = new URL(url.trim()).hostname.toLowerCase().replace(/^www\./, '')
  } catch {
    return null
  }
  const on = (site: string) => host === site || host.endsWith(`.${site}`)
  if (on('youtube.com') || host === 'youtu.be') return 'Video'
  if (host === 'servicenow.com' && /^\/community\//.test(pathOf(url))) return 'Article'
  if (on('community.servicenow.com')) return 'Article'
  if (host === 'github.com') return 'Repo'
  return null
}

function pathOf(url: string): string {
  try {
    return new URL(url.trim()).pathname
  } catch {
    return ''
  }
}
