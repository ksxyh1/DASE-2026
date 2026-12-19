import 'dotenv/config'
import express from 'express'

const app = express()
const port = Number(process.env.PORT || 8787)
const baseUrl = process.env.YUANJING_BASE_URL || 'https://maas-api.ai-yuanjing.com/openapi/compatible-mode/v1'
const configuredTimeout = Number(process.env.YUANJING_TIMEOUT_MS || 60000)
const requestTimeoutMs = Number.isFinite(configuredTimeout) ? Math.min(Math.max(configuredTimeout, 10000), 120000) : 60000
let activeRequests = 0
const maxConcurrentRequests = 2

app.use(express.json({ limit: '2mb' }))
app.disable('x-powered-by')
app.use((_request, response, next) => {
  response.setHeader('X-Content-Type-Options', 'nosniff')
  response.setHeader('Referrer-Policy', 'no-referrer')
  next()
})

app.get('/api/health', (_request, response) => {
  response.json({ ok: true, configured: Boolean(process.env.YUANJING_API_KEY && process.env.YUANJING_MODEL) })
})

app.post('/api/chat', async (request, response) => {
  const { messages, model: requestedModel, temperature } = request.body || {}
  const apiKey = process.env.YUANJING_API_KEY
  const model = requestedModel || process.env.YUANJING_MODEL

  if (!apiKey || !model) {
    return response.status(400).json({ error: '请先在 .env 中填写 YUANJING_API_KEY 和 YUANJING_MODEL。' })
  }

  if (!Array.isArray(messages) || messages.length === 0 || messages.length > 40) {
    return response.status(400).json({ error: 'messages 不能为空。' })
  }

  if (messages.some((message) => !message || !['system', 'user', 'assistant'].includes(message.role) || typeof message.content !== 'string' || !message.content.trim() || message.content.length > 20000)) {
    return response.status(400).json({ error: '消息格式无效或单条消息过长。' })
  }

  if (typeof temperature !== 'undefined' && (typeof temperature !== 'number' || temperature < 0 || temperature > 2)) {
    return response.status(400).json({ error: 'temperature 必须是 0 到 2 之间的数字。' })
  }

  if (activeRequests >= maxConcurrentRequests) {
    return response.status(429).json({ error: '当前请求较多，请稍后再试。' })
  }

  activeRequests += 1
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), requestTimeoutMs)
  const abortOnDisconnect = () => controller.abort()
  response.on('close', abortOnDisconnect)
  try {
    const upstream = await fetch(`${baseUrl.replace(/\/$/, '')}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify({ model, messages, temperature: typeof temperature === 'number' ? temperature : 0.6 }),
      signal: controller.signal
    })
    const body = await upstream.text()
    if (!response.headersSent) {
      response.status(upstream.status).type(upstream.headers.get('content-type') || 'application/json').send(body)
    }
  } catch (error) {
    const message = error.name === 'AbortError' ? '元景请求超时，请稍后重试。' : `无法连接联通元景 MaaS：${error.message}`
    if (!response.headersSent) response.status(502).json({ error: message })
  } finally {
    clearTimeout(timeout)
    response.off('close', abortOnDisconnect)
    activeRequests -= 1
  }
})

app.listen(port, 'localhost', () => {
  console.log(`写作过程助手 API 服务已启动：http://localhost:${port}`)
})
