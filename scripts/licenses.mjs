import {readdirSync,existsSync,readFileSync,mkdirSync,copyFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
const modules='node_modules',output='third-party-licenses'
mkdirSync(output,{recursive:true})
const packages=readdirSync(modules).filter(n=>!n.startsWith('.')).flatMap(n=>n.startsWith('@')?readdirSync(join(modules,n)).map(child=>`${n}/${child}`):[n])
const rows=[]
for(const name of packages){
  const base=join(modules,name)
  if(!existsSync(join(base,'package.json')))continue
  const pkg=JSON.parse(readFileSync(join(base,'package.json'),'utf8'))
  const files=readdirSync(base).filter(n=>/^(license|licence|copying|notice)(\.|$)/i.test(n))
  const dest=join(output,name);mkdirSync(dest,{recursive:true})
  for(const file of files)copyFileSync(join(base,file),join(dest,file))
  rows.push(`| ${name} | ${pkg.version} | ${typeof pkg.license==='string'?pkg.license:'See package'} | ${files.join(', ')||'See package distribution'} |`)
}
writeFileSync(join(output,'INDEX.md'),'# Bundled and build dependency licenses\n\n| Package | Version | License | Text files |\n| --- | --- | --- | --- |\n'+rows.sort().join('\n')+'\n')
