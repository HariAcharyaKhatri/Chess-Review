// Run from inside the extracted pack in a Chess Review checkout after npm ci.
// Optional argument = path to a folder holding the data. No network or engine access.
import { Chess } from 'chess.js'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'

const dir = process.argv[2] || fileURLToPath(new URL('./data/', import.meta.url))
const read = n => JSON.parse(readFileSync(join(dir, n), 'utf8'))
const report = read('manifest.json')
for (const [name, hash] of Object.entries(report.sha256)) {
  assert.equal(createHash('sha256').update(readFileSync(join(dir, name))).digest('hex'),hash,name)
}
const lines = read('openingsData.json')
const graph = read('openingGraph.json')
assert.equal(lines.length, report.counts.lines)
assert.equal(read('provenance.json').length, lines.length)
assert.equal(graph.length, report.counts.graph_positions_incl_start)
const keys = new Set(graph.map(node=>node[0]))
assert.equal(keys.size,graph.length)
const seen = new Set()
const visited = new Set([0])
const used = new Set()
let plies = 0
const fen4 = c => c.fen().split(' ').slice(0,4).join(' ')
assert.equal(fen4(new Chess()),graph[0][0])
for (const [id,line] of lines.entries()) {
  const game = new Chess()
  const moves = []
  let index = 0
  for (const san of line.moves.split(' ')) {
    const m = game.move(san,{strict:true})
    assert.equal(m.san,san,'Noncanonical SAN, row '+id)
    const uci = m.from+m.to+(m.promotion||'')
    moves.push(uci)
    const edge = graph[index][2].find(e=>e[0]===uci)
    assert.ok(edge,'Missing edge at row '+id)
    assert.equal(edge[1],san)
    used.add(index+' '+uci)
    assert.ok(edge[3] >= 0 && edge[3] < lines.length)
    index = edge[2]
    assert.equal(graph[index][0],fen4(game),'Wrong destination, row '+id+' '+san)
    visited.add(index)
    plies++
  }
  assert.ok(graph[index][1].includes(id),'Missing terminal row '+id)
  const seq=moves.join(' ')
  assert.ok(!seen.has(seq),'Duplicate sequence '+id)
  seen.add(seq)
}
assert.equal(visited.size,graph.length)
assert.equal(used.size,graph.reduce((n,x)=>n+x[2].length,0))
assert.equal(used.size,report.counts.legal_continuations)
assert.equal(plies,report.counts.plies_replayed)
assert.equal(graph.reduce((n,x)=>n+x[1].length,0),lines.length)
assert.equal(graph.filter(x=>x[1].length>0).length,report.counts.named_positions)
assert.equal(new Set(lines.map(x=>x.eco)).size,500)
assert.equal(new Set(lines.map(x=>x.name)).size,report.counts.unique_names)
console.log(JSON.stringify({lines:lines.length,plies,positions:visited.size,edges:used.size,strictReplay:'passed'}))
