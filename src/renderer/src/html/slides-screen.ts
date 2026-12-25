// Comes before the library that draws the slides, which keeps these as it finds them.

// A page that is not on screen gets no frames, and the charts wait for them.
window.requestAnimationFrame = (run) => window.setTimeout(() => run(performance.now()), 16)
// Charts are drawn as pictures: twice as fine, so they stay sharp when zoomed in.
Object.defineProperty(window, 'devicePixelRatio', { value: 2 })
