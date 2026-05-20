import assert from "node:assert/strict"
import test from "node:test"
import { probeXpodTaskCapabilities } from "../src/xpod-capabilities.js"

test("detects installed xpod 0.3 package and current public task API availability", async () => {
  const capabilities = await probeXpodTaskCapabilities()

  assert.equal(capabilities.hasPackage, true)
  assert.match(capabilities.version, /^0\.3\./)
  assert.equal(Array.isArray(capabilities.rootTaskExports), true)

  if (!capabilities.publicTaskApiAvailable) {
    assert.equal(capabilities.hasRootTaskService, false)
    assert.equal(capabilities.hasRootTaskSubmit, false)
    assert.equal(capabilities.hasTaskSubpath, false)
    assert.equal(
      capabilities.errors.some((error) => error.code === "ERR_PACKAGE_PATH_NOT_EXPORTED"),
      true,
    )
  }
})

test("reports public task API availability when a future xpod export appears", async () => {
  const capabilities = await probeXpodTaskCapabilities({
    packageJson: { version: "0.3.1" },
    async importer(specifier) {
      if (specifier === "@undefineds.co/xpod") {
        return {
          TaskService: class TaskService {},
        }
      }
      throw Object.assign(new Error("not exported"), { code: "ERR_PACKAGE_PATH_NOT_EXPORTED" })
    },
  })

  assert.equal(capabilities.version, "0.3.1")
  assert.equal(capabilities.hasRootTaskService, true)
  assert.equal(capabilities.publicTaskApiAvailable, true)
})
