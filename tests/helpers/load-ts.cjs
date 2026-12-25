const { readFileSync } = require('node:fs')
const { dirname, resolve } = require('node:path')
const vm = require('node:vm')
const ts = require('typescript')

module.exports = function loadTs(path, overrides = {}, globals = {}) {
  const exported = {}
  const output = ts.transpileModule(readFileSync(path, 'utf8'), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX
    }
  }).outputText
  vm.runInNewContext(
    output,
    {
      exports: exported,
      console,
      setTimeout,
      clearTimeout,
      Buffer,
      TextDecoder,
      ...globals,
      require: Object.assign(
        (name) =>
          overrides[name] ??
          (name.startsWith('.')
            ? loadTs(resolve(dirname(path), `${name}.ts`), overrides, globals)
            : require(name)),
        { resolve: require.resolve }
      )
    },
    { filename: path }
  )
  return exported
}
