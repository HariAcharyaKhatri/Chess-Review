import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { Chess } from 'chess.js'
const read = n => JSON.parse(readFileSync(new URL(n,import.meta.url),'utf8'))
const g = read('./data/openingGraph.json')
const ix = new Map(g.map(([f],i)=>[f,i]))
const cases = read('./examples.json')
const check = (input) => {
  const game = new Chess()
  let id=0, first=null, reentry=null, alternatives=[]
  const tokens=input.split(' ')
  for (let i=0;i<tokens.length;i++) {
    const token=tokens[i]
    const before=id
    const san=game.move(token,{strict:true}).san
    const edge=g[before]?.[2].find(e=>e[1]===san)
    if (!edge && !first) {
      first=i+1
      alternatives=g[before]?.[2].map(e=>e[1])||[]
    }
    id=ix.get(game.fen().split(' ').slice(0,4).join(' '))
    if (edge) assert.equal(edge[2],id)
    if (first && id!==undefined && reentry===null) reentry=i+1
  }
  return {id, game, first, reentry, alternatives, count:first===null?tokens.length:first-1}
}
for (const x of cases) {
  const a=check(x.moves)
  if (x.matchedPlies!==undefined) assert.equal(a.count,x.matchedPlies)
  if (x.equivalent) assert.equal(a.id,check(x.equivalent).id)
  if (x.continuationsBeforeExit) assert.deepEqual(a.alternatives,x.continuationsBeforeExit)
  if (x.reentryAtPly) assert.equal(a.reentry,x.reentryAtPly)
  if (x.terminalNamed) assert.ok(g[a.id][1].length)
  if (x.lastIsUnnamed) assert.equal(g[a.id][1].length,0)
  if (x.criticalSan) assert.ok(a.game.isCheckmate())
  if (x.noContinuation) {
    assert.equal(g[a.id][2].length,0)
    assert.ok(a.game.move(x.nextLegalExample,{strict:true}))
  }
}
console.log('Graph and legal-move fixtures passed:',cases.length)
