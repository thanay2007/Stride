"use client";
export default function Failure({ reset }: { reset: () => void }) {
  return (
    <main className="wrap">
      <h1>Something went wrong.</h1>
      <button className="btn" onClick={reset}>
        Try again
      </button>
    </main>
  );
}
