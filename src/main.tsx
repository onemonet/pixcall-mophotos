import {createRoot} from 'react-dom/client'
import {HeroUIProvider} from '@heroui/react'
import App from './App'
import 'leaflet/dist/leaflet.css'
import './styles/main.css'
createRoot(document.getElementById('root')!).render(<HeroUIProvider><App/></HeroUIProvider>)
