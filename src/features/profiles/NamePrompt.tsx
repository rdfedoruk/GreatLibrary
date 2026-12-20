import { NameForm } from './NameForm'
import './profiles.css'

/** Asks a new account for a public name. Stays until they give one. */
export function NamePrompt({ onSaved }: { onSaved: (slug: string) => void }) {
  return (
    <section className="name-prompt" aria-label="Choose your public name">
      <h2>What should we call you?</h2>
      <p>
        This is the name people see on what you submit and comment. Until you pick
        one, you’re shown as “Member”. Your email address is never shown.
      </p>
      <NameForm initial="" onSaved={onSaved} />
    </section>
  )
}
