import { Link } from 'react-router'
import { useConnection } from '@/features/connection/use-connection'
import { BrandMark } from '@/components/brand'
import { Icon, type IconName } from '@/components/ui/icon'

const suggestions: {
  title: string
  description: string
  prompt: string
  icon: IconName
  color: string
}[] = [
  {
    title: 'Make something',
    description: 'Write an introduction or draft',
    prompt: 'Help me write a thoughtful introduction for my personal website.',
    icon: 'write',
    color: 'peach',
  },
  {
    title: 'Figure it out',
    description: 'Understand a difficult topic',
    prompt: 'Explain a complex topic to me using a simple, everyday analogy.',
    icon: 'learn',
    color: 'lavender',
  },
  {
    title: 'Build an idea',
    description: 'Break a project into steps',
    prompt: 'Help me break down a coding project into small, achievable steps.',
    icon: 'code',
    color: 'blue',
  },
  {
    title: 'Find a little focus',
    description: 'Plan a manageable week',
    prompt: 'Help me create a realistic plan for a productive week.',
    icon: 'plan',
    color: 'green',
  },
]

export function WelcomeScreen({
  onSelectPrompt,
}: {
  onSelectPrompt: (prompt: string) => void
}) {
  const connection = useConnection()
  return (
    <section className="welcome-screen" aria-labelledby="welcome-title">
      <div className="welcome-emblem">
        <BrandMark />
      </div>
      <h1 id="welcome-title">
        Where will your
        <br />
        <span>curiosity take you?</span>
      </h1>
      <p className="welcome-description">
        Write, learn, and work through ideas with AI.
        {connection.status !== 'connected' && (
          <>
            <br />
            <Link to="/settings">Connect your OpenRouter key</Link> to get
            started.
          </>
        )}
      </p>
      <div className="suggestion-grid">
        {suggestions.map((suggestion) => (
          <button
            type="button"
            key={suggestion.title}
            className="suggestion-card"
            onClick={() => onSelectPrompt(suggestion.prompt)}
          >
            <span className={`suggestion-icon ${suggestion.color}`}>
              <Icon name={suggestion.icon} />
            </span>
            <span className="suggestion-title">{suggestion.title}</span>
            <span className="suggestion-description">
              {suggestion.description}
            </span>
          </button>
        ))}
      </div>
    </section>
  )
}
