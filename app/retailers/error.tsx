'use client';

export default function RetailerError({ reset }: { error: Error; reset: () => void }) {
  return <section className="app-panel" role="alert"><h2>This page could not be loaded</h2><button type="button" className="app-button" onClick={reset}>Try again</button></section>;
}
