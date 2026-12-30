import { Component, type ReactNode } from "react";

/** Says so when a page cannot be shown, in place of an empty screen. */
export class PageBoundary extends Component<{ path: string; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidUpdate(previous: { path: string }) {
    if (this.state.failed && previous.path !== this.props.path) this.setState({ failed: false });
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="page">
        <section className="card empty" role="alert">
          <h1>This page could not be shown</h1>
          <p>Check your internet connection, then load it again.</p>
          <p>
            <button type="button" onClick={() => window.location.reload()}>
              Load the page again
            </button>
          </p>
        </section>
      </div>
    );
  }
}
