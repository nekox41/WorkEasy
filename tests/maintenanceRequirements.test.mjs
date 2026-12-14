import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

// Vite handles the production JSON import. Inline the same fixture for Node's
// built-in test runner so this suite doesn't require Vite or browser dependencies.
const data = readFileSync(new URL('../src/data/maintenanceRequirements.json', import.meta.url), 'utf8')
const source = readFileSync(new URL('../src/api/Task/maintenanceRequirements.js', import.meta.url), 'utf8')
const jsonImport = "import requirements from '../../data/maintenanceRequirements.json'"
assert.ok(source.includes(jsonImport))
const testModule = source.replace(jsonImport, () => 'const requirements = ' + data)
const { findMaintenanceRequirementDetail: find } = await import(
  'data:text/javascript;base64,' + Buffer.from(testModule).toString('base64')
)
const requirements = JSON.parse(data)

test('finds the method and source for a short device label in the report system cell', () => {
  const result = find('消防供水设施-无分类-阀门', 'a.管网阀门状态外观检查')
  assert.equal(result?.text, requirements['消防供水设施']['阀门']['管网阀门状态外观检查']['测试方法和要求'])
  assert.equal(result?.source, '报告 4433302 · PDF第11页')
})

test('never borrows a sprinkler method across subtypes or guesses a missing subtype', () => {
  assert.ok(find('自动喷水灭火系统-湿式系统-喷头', 'b．外观、安装')?.text)
  assert.equal(find('自动喷水灭火系统-预作用系统-喷头', 'b．外观、安装'), null)
  assert.equal(find('喷头', 'b．外观、安装'), null)
  assert.equal(find('自动喷水灭火系统-未知系统-喷头', 'b．外观、安装'), null)
})

test('preserves legacy hydrant aliases and device-only fallback', () => {
  assert.ok(find('消火栓(自动寻的灭火装置)灭火系统-临时高压系统-联动控制功能(新规范)', 'a.消火栓按钮报警功能')?.text)
  assert.ok(find('消防水泵接合器', '检查完好状况')?.text)
})

test('preserves all methods and intentional blanks in both complete path formats', () => {
  for (const [system, devices] of Object.entries(requirements)) {
    const [name, subtype = '无分类'] = system.split(':')
    for (const [device, checks] of Object.entries(devices)) {
      for (const [item, detail] of Object.entries(checks)) {
        const expected = detail['测试方法和要求'] || null
        for (const [path, label] of [
          [system + '-' + device, item],
          [[name, subtype, device].join('-'), 'a. ' + item]
        ]) {
          assert.equal(find(path, label)?.text ?? null, expected, path + ' / ' + label)
        }
      }
    }
  }
})
