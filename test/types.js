'use strict'

const { execFile } = require('child_process')
const { promisify } = require('util')
const { readFileSync } = require('fs')
const test = require('ava').default
const path = require('path')

const { dependencies } = require('../package.json')

const DECLARATIONS = path.join(__dirname, '../src/index.d.ts')
const FIXTURE = path.join(__dirname, 'types/options.cts')

const RESOLUTIONS = [
  ['node16', 'node16'],
  ['node18', 'node16'],
  ['nodenext', 'nodenext'],
  ['preserve', 'bundler']
]

const tsc = path.join(
  path.dirname(require.resolve('typescript/package.json')),
  'bin/tsc'
)

const typecheck = ([module, moduleResolution]) =>
  promisify(execFile)(process.execPath, [
    tsc,
    '--noEmit',
    '--strict',
    '--exactOptionalPropertyTypes',
    '--ignoreConfig',
    ...['--module', module],
    ...['--moduleResolution', moduleResolution],
    ...['--target', 'es2022'],
    ...['--types', 'node'],
    FIXTURE
  ]).catch(error => {
    throw new Error(error.stdout)
  })

for (const resolution of RESOLUTIONS) {
  test(`the declarations type check under module ${resolution[0]}`, async t => {
    await t.notThrowsAsync(typecheck(resolution))
  })
}

test('every package the declarations import is a dependency', t => {
  const imported = [
    ...readFileSync(DECLARATIONS, 'utf8').matchAll(/import\('([^']+)'/g)
  ].map(([, name]) => name)

  t.true(imported.length > 0)
  t.deepEqual(
    imported.filter(name => !(name in dependencies)),
    []
  )
})
