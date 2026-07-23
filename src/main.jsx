import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import TeaLedger from './tea-ledger.jsx'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <TeaLedger />
  </StrictMode>,
)
