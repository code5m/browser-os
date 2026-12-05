import assert from 'node:assert/strict';
import { projectBuildCommands } from '../src/capabilities/workspace/model/projectBuild.mjs';
const entry=name=>({name,is_dir:false});
assert.deepEqual(projectBuildCommands([entry('package.json')],{scripts:{build:'vite build',test:'vitest','unsafe;rm':'other'}}).map(x=>x.command),['npm run build','npm run test']);
assert.deepEqual(projectBuildCommands([entry('package.json')],null),[]);
assert.equal(projectBuildCommands([entry('build.gradle'),entry('gradlew.bat')],null,true)[0].command,'.\\gradlew.bat build');
assert.equal(projectBuildCommands([entry('build.gradle'),entry('gradlew')],null,false)[0].command,'./gradlew build');
assert.equal(projectBuildCommands([{name:'pom.xml',is_dir:true}],null).length,0);

assert.deepEqual(projectBuildCommands([entry('pom.xml'),entry('mvnw')],null,false).map(x=>x.command),['./mvnw package','./mvnw test','./mvnw clean','./mvnw verify']);
assert.deepEqual(projectBuildCommands([entry('pom.xml'),entry('mvnw.cmd')],null,true).map(x=>x.command),['.\\mvnw.cmd package','.\\mvnw.cmd test','.\\mvnw.cmd clean','.\\mvnw.cmd verify']);
assert.deepEqual(projectBuildCommands([entry('build.gradle.kts')],null,false).map(x=>x.command),['gradle build','gradle test','gradle tasks','gradle clean']);
