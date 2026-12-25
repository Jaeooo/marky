// Runs in slides.html, a frame that nobody sees and that has an origin of its own: nothing a
// PowerPoint file puts in it reaches the app. It is given one file and answers with its page.
import '../renderer/src/html/slides-script'
import type { SlidesPage } from '../shared/page'

declare const muniSlides: (file: string, password?: string) => Promise<SlidesPage | string>

addEventListener('message', ({ data, source }: MessageEvent) => {
  if (source !== parent) return
  const { file, password } = data as { file: Uint8Array<ArrayBuffer>; password?: string }
  muniSlides(URL.createObjectURL(new Blob([file])), password).then(
    (drawn) => parent.postMessage(drawn, '*'),
    (error) => parent.postMessage(String(error), '*')
  )
})
parent.postMessage('ready', '*')
