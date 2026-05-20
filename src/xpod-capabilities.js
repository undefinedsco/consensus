import { createRequire } from "node:module"

const require = createRequire(import.meta.url)
const defaultImporter = (specifier) => import(specifier)

export async function probeXpodTaskCapabilities({
  importer = defaultImporter,
  packageJson,
} = {}) {
  const root = await tryImport(importer, "@undefineds.co/xpod")
  const packageInfo = packageJson ? { ok: true, module: packageJson } : await readPackageJson(importer)
  const taskSubpath = await tryImport(importer, "@undefineds.co/xpod/api/tasks")

  const rootExports = root.ok ? Object.keys(root.module) : []
  const hasRootTaskService = rootExports.includes("TaskService")
  const hasRootTaskSubmit = typeof root.module?.tasks?.submit === "function"
  const hasTaskSubpath = taskSubpath.ok

  return {
    ok: true,
    version: packageInfo.module?.version,
    hasPackage: root.ok,
    hasRootTaskService,
    hasRootTaskSubmit,
    hasTaskSubpath,
    rootTaskExports: rootExports.filter((key) => /task|run/i.test(key)).sort(),
    publicTaskApiAvailable: hasRootTaskService || hasRootTaskSubmit || hasTaskSubpath,
    errors: [
      root.ok ? null : { specifier: "@undefineds.co/xpod", code: root.error.code, message: root.error.message },
      taskSubpath.ok ? null : { specifier: "@undefineds.co/xpod/api/tasks", code: taskSubpath.error.code, message: taskSubpath.error.message },
    ].filter(Boolean),
  }
}

async function readPackageJson(importer) {
  if (importer !== defaultImporter) {
    return tryImport(importer, "@undefineds.co/xpod/package.json")
  }

  try {
    return {
      ok: true,
      module: require("@undefineds.co/xpod/package.json"),
    }
  } catch {
    return tryImport(importer, "@undefineds.co/xpod/package.json")
  }
}

async function tryImport(importer, specifier) {
  try {
    const module = await importer(specifier)
    return { ok: true, module: module.default ?? module }
  } catch (error) {
    return {
      ok: false,
      error: {
        code: error.code ?? error.name,
        message: error.message,
      },
    }
  }
}
