/** A picture opened over the page (`photo-viewer`), fetched the first time one is asked for: no screen opens with it. */

import { tr } from "../../i18n/tr";
import { appError } from "./dialog";
import type { PhotoViewerProps } from "./photo-viewer-frame";
import { lazyArt } from "./mark-parts";

const viewer = lazyArt(() => import("./photo-viewer"));

/** Settles once a picture can be opened; it fails in a browser that is offline and never fetched the viewer. */
export const viewerReady = viewer.preload;

/** Runs `open` once a picture can be, or says that the connection is what is missing. */
export const whenViewable = (open: () => void) => void viewerReady().then(open, () => appError(tr.errors.openFailed));

export function PictureViewer(props: PhotoViewerProps) {
  const ready = viewer.useArt();
  return ready ? <ready.PhotoViewer {...props} /> : null;
}
