import { analyze } from './chart-engine.js'

self.onmessage = ({data}) => {
  try {
    self.postMessage(analyze(data, 22050))
  } catch (error) {
    self.postMessage({error:error.message})
  }
}
