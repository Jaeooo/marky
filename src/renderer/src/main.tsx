import React, { lazy, Suspense } from 'react'
import ReactDOM from 'react-dom/client'
import { I18nextProvider } from 'react-i18next'
import TabBar from './components/TabBar'
import { i18n } from './i18n'
import './styles/fonts.css'
import './styles/globals.css'

// The tab bar is a page of its own and never needs the document viewers.
const App = lazy(() => import('./App'))
const PrintDocument = lazy(() => import('./output/PrintDocument'))

// A mouse click leaves focus where it was instead of on the button, so the arrow keys
// keep driving the viewer after a toolbar click. Tab still reaches every button.
document.addEventListener(
  'mousedown',
  (e) => {
    if (e.button === 0 && (e.target as Element).closest('button')) e.preventDefault()
  },
  true
)

document.documentElement.lang = i18n.language
document.documentElement.classList.toggle('document-output', window.marky.isOutputWindow)

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <I18nextProvider i18n={i18n}>
      <Suspense fallback={null}>
        {window.marky.isOutputWindow ? (
          <PrintDocument />
        ) : window.marky.isTabBar ? (
          <TabBar />
        ) : (
          <App />
        )}
      </Suspense>
    </I18nextProvider>
  </React.StrictMode>
)
