// Keep one office (and its desk assignments) once built. A cancelled build must settle before
// another starts: the renderer and loaders cannot all be interrupted mid-operation.
export function createOfficeLifecycle({ loadOffice, onLoading, onReady, onError }) {
  let visible = false
  let office = null
  let opening = null

  const failed = (error) => {
    office?.dispose()
    office = null
    onError(error)
  }
  const show = () => {
    try {
      onReady(office)
      office.setActive(true)
    } catch (error) {
      failed(error)
    }
  }
  const open = async () => {
    if (!visible || opening || office) return
    const request = new AbortController()
    opening = request
    onLoading()
    try {
      const next = await loadOffice(request.signal)
      if (request.signal.aborted) {
        await next.dispose()
        return
      }
      office = next
      show()
    } catch (error) {
      if (!request.signal.aborted) failed(error)
    } finally {
      opening = null
      if (request.signal.aborted) void open()
    }
  }

  return {
    setVisible(next) {
      if (visible === next) return
      visible = next
      if (visible) {
        if (office) show()
        else void open()
      } else {
        opening?.abort()
        office?.setActive(false)
      }
    },
    retry: open,
  }
}
