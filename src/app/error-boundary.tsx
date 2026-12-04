import { Component, type PropsWithChildren } from 'react'

type State = { hasError: boolean }

export class ErrorBoundary extends Component<PropsWithChildren, State> {
  state: State = { hasError: false }

  static getDerivedStateFromError(): State {
    return { hasError: true }
  }

  render() {
    if (this.state.hasError) {
      return (
        <main className="empty-page" role="alert">
          <h1>The workspace stopped responding</h1>
          <p>
            Reload Forma to try again. Saved conversations remain on this
            device; unsaved text may be lost.
          </p>
          <a className="text-action" href="/">
            Reload application
          </a>
        </main>
      )
    }
    return this.props.children
  }
}
