export async function askYuanjing({ model, messages }) {
  const controller = new AbortController()
  const timeout = window.setTimeout(() => controller.abort(), 65000)

  try {
  const response = await fetch('/api/chat', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      model,
      messages
    }),
    signal: controller.signal
  })

  if (!response.ok) {
    const data = await response.json().catch(() => ({}))
    throw new Error(data.error || `元景接口调用失败（${response.status}）`)
  }

  const data = await response.json()
  return data.choices?.[0]?.message?.content || '模型没有返回内容。'
  } catch (error) {
    if (error.name === 'AbortError') throw new Error('请求超时，请检查网络或稍后重试。')
    throw error
  } finally {
    window.clearTimeout(timeout)
  }
}
