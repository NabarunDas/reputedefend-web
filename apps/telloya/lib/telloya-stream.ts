/**
 * The public Cloudflare Stream embed, copied from the approved iframe.
 * The page does not load it until the visitor presses Play. That action adds
 * autoplay=true so playback can start with sound. Loop stays off, the player
 * is not muted, and no second caption track is requested.
 * The host must stay the same value as telloyaStreamFrameOrigin in the security policy.
 */
export const telloyaStreamIframeSrc =
  "https://customer-k6b36ti9xjcfwdlg.cloudflarestream.com/b94516e33ac5c81c16e437f9cebe83c1/iframe?poster=https%3A%2F%2Fcustomer-k6b36ti9xjcfwdlg.cloudflarestream.com%2Fb94516e33ac5c81c16e437f9cebe83c1%2Fthumbnails%2Fthumbnail.jpg%3Ftime%3D%26height%3D600"

export const telloyaStreamPlaybackSrc = `${telloyaStreamIframeSrc}&autoplay=true`

export const telloyaStreamPlayer = {
  frameOrigin: "https://customer-k6b36ti9xjcfwdlg.cloudflarestream.com",
  iframeSrc: telloyaStreamIframeSrc,
  playbackSrc: telloyaStreamPlaybackSrc,
  allow: "accelerometer; gyroscope; autoplay; encrypted-media; picture-in-picture;",
  title: "Telloya illustrative film",
  playLabel: "Play the Telloya illustrative film",
  description:
    "Illustrative film with captions in the picture. It is not a recording of a real customer. The interactive sample on the See example page is separate and books nothing.",
  captionAlternative:
    "If the on-picture captions are hard to read, use the transcript status below or the interactive sample.",
  transcriptStatus: "pending-verified-source",
  transcriptControlLabel: "Transcript status",
  transcriptNote:
    "A verified word-for-word transcript of the approved film has not been supplied in this repository. The captions in the picture remain the current accessible alternative until the owner provides a verified source.",
  loadingLabel: "Loading the Telloya film.",
  errorLabel: "The film did not load. You can retry, or open the interactive sample instead.",
  retryLabel: "Retry the film",
  sampleHref: "/demo",
  sampleLabel: "Open the interactive sample",
  loadTimeoutMs: 12_000,
} as const
