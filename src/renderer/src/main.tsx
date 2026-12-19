import React from 'react'
import ReactDOM from 'react-dom/client'
import { I18nextProvider } from 'react-i18next'
import App from './App'
import PrintDocument from './output/PrintDocument'
import TabBar from './components/TabBar'
import { i18n } from './i18n'
import './styles/fonts.css'
import './styles/globals.css'

document.documentElement.lang = i18n.language
document.documentElement.classList.toggle('document-output', window.marky.isOutputWindow)

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <I18nextProvider i18n={i18n}>
      {window.marky.isOutputWindow ? (
        <PrintDocument />
      ) : window.marky.isTabBar ? (
        <TabBar />
      ) : (
        <App />
      )}
    </I18nextProvider>
  </React.StrictMode>
)
