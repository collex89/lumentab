import { useRef } from 'react';

/** A video, so there's something to see even while the server is asleep. */
export function WatchDemo() {
  const dialog = useRef<HTMLDialogElement>(null);
  const video = useRef<HTMLVideoElement>(null);

  function open() {
    dialog.current?.showModal();
    // If the browser won't start it, the player's own button still does.
    video.current?.play().catch(() => {});
  }

  function rewind() {
    if (!video.current) return;
    video.current.pause();
    video.current.currentTime = 0;
  }

  return (
    <>
      <button type="button" className="watch" onClick={open}>
        <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
          <path d="M2 1v10l9-5z" />
        </svg>
        Watch demo
      </button>
      <dialog
        ref={dialog}
        className="demo"
        aria-labelledby="demo-title"
        onClose={rewind}
        onClick={(event) => {
          if (event.target === event.currentTarget) event.currentTarget.close();
        }}
      >
        <div>
          <header>
            <h2 id="demo-title">LumenTab in 79 seconds</h2>
            <button type="button" className="quiet" onClick={() => dialog.current?.close()}>
              Close
            </button>
          </header>
          <video
            ref={video}
            src="/demo.mp4"
            width="1920"
            height="1080"
            preload="none"
            controls
            playsInline
            aria-describedby="demo-about"
          >
            <track kind="captions" src="/demo.vtt" srcLang="en" label="English" />
          </video>
          <p id="demo-about">
            Has sound. The agent caught in it was released on the live site and paid real testnet
            USDC. You can also <a href="/live-catch.mp4">watch the plain screen recording</a>.
          </p>
        </div>
      </dialog>
    </>
  );
}
