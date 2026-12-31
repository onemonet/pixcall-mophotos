import assert from 'node:assert/strict'
import {readdirSync,readFileSync} from 'node:fs'
import {basename,join} from 'node:path'
import {test} from 'node:test'
import ts from 'typescript'

const json=path=>JSON.parse(readFileSync(path,'utf8'))

test('gallery and shell do not depend on Pixcall runtime or SQLite',()=>{
  const violations=[]
  const denied=new Set(['data','sqliteClient','scanCleanup','libraryRoot','sqliteTransaction'])
  for(const dir of ['src/modules/gallery','src/modules/shell']){
    for(const name of readdirSync(dir,{recursive:true}).filter(name=>/\.[tj]sx?$/.test(name))){
      const path=join(dir,name),source=ts.createSourceFile(path,readFileSync(path,'utf8'),ts.ScriptTarget.Latest,true)
      function check(node,reference,typeOnly){
        if(typeOnly||!reference||!ts.isStringLiteral(reference))return
        const value=reference.text
        if(value==='pixcall'||denied.has(basename(value).replace(/\.[tj]sx?$/,''))){
          const line=source.getLineAndCharacterOfPosition(node.getStart(source)).line+1
          violations.push(path+':'+line+' imports '+value)
        }
      }
      function visit(node){
        if(ts.isImportDeclaration(node)){
          const clause=node.importClause, bindings=clause?.namedBindings
          const onlyTypes=clause?.isTypeOnly||(!clause?.name&&bindings&&ts.isNamedImports(bindings)&&bindings.elements.length>0&&bindings.elements.every(item=>item.isTypeOnly))
          check(node,node.moduleSpecifier,onlyTypes)
        }else if(ts.isExportDeclaration(node))check(node,node.moduleSpecifier,node.isTypeOnly)
        else if(ts.isCallExpression(node)&&node.expression.kind===ts.SyntaxKind.ImportKeyword)check(node,node.arguments[0],false)
        ts.forEachChild(node,visit)
      }
      visit(source)
    }
  }
  assert.deepEqual(violations,[])
})

test('release manifests and locale keys stay in sync',()=>{
  const normalize=manifest=>{
    const copy=JSON.parse(JSON.stringify(manifest)); copy.contributes.page.entry=''
    for(const command of copy.contributes.commands)if(command.entry)command.entry=''
    return copy
  }
  const manifest=json('manifest.json'), dev=json('manifest.dev.json'), pkg=json('package.json')
  assert.equal(manifest.id,'pixcall-mophotos')
  assert.equal(pkg.name,manifest.id)
  assert.equal(manifest.author,'onemo')
  for(const items of [manifest.contributes.commands,manifest.contributes.context_menus,manifest.contributes.app_menus]){
    assert.ok(items.length>0)
    assert.ok(items.every(item=>item.command==='mophotos.open'))
  }
  const lock=json('package-lock.json')
  for(const metadata of [lock,lock.packages['']]){
    assert.equal(metadata.name,pkg.name)
    assert.equal(metadata.version,pkg.version)
  }
  for(const locale of ['en','zh-CN','zh-TW']){
    const strings=json('l10n/'+locale+'.json')
    for(const key of ['name','title','open'])assert.match(strings[key],/MoPhotos/)
  }
  assert.equal(manifest.version,pkg.version)
  assert.deepEqual(normalize(dev),normalize(manifest))
  assert.equal(manifest.contributes.page.entry,'index.html')
  for(const locale of ['zh-CN','zh-TW'])
    assert.deepEqual(Object.keys(json('l10n/'+locale+'.json')).sort(),Object.keys(json('l10n/en.json')).sort())
})
