import registerRendererEvents from './rendererEvent'
import { registerWebRequest } from './mfHost'
import { registerWebviewGuard } from './bilibili'
import { disconnect } from './bot'
import { stopServer } from './obsServer'

export default () => {
  registerRendererEvents()
  registerWebviewGuard()

  global.lx.event_app.on('main_window_created', () => {
    registerWebRequest()
  })

  global.lx.event_app.on('main_window_close', () => {
    disconnect()
    void stopServer()
  })
}
