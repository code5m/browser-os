// Read-only build hints based on the freshly listed directory. Never execute
// project-supplied scripts, infer dependencies, or pass shell text to a runner.
export function projectBuildCommands(entries,manifest,windows=false){
  const files=new Set(entries.filter(item=>!item.is_dir).map(item=>item.name));
  const commands=[];
  const add=(tool,command,detail)=>commands.push({tool,command,detail});
  if(files.has("pom.xml")){
    const wrapper=windows?files.has("mvnw.cmd"):files.has("mvnw");
    const executable=wrapper?(windows?".\\mvnw.cmd":"./mvnw"):"mvn";
    for(const goal of ["package","test","clean","verify"])add("Maven",executable+" "+goal,"需要项目适用 JDK/Maven；执行前核对配置，clean 删除构建产物");
  }
  if(files.has("build.gradle")||files.has("build.gradle.kts")){
    const wrapper=windows?files.has("gradlew.bat"):files.has("gradlew");
    const executable=wrapper?(windows?".\\gradlew.bat":"./gradlew"):"gradle";
    for(const goal of ["build","test","tasks","clean"])add("Gradle",executable+" "+goal,"需要项目适用的 Gradle/JDK；执行项目配置，clean 删除构建产物");
  }
  if(files.has("package.json")&&manifest&&typeof manifest==="object"){
    for(const name of ["build","test","lint","check"]){
      if(typeof manifest.scripts?.[name]==="string")add("Node.js","npm run "+name,"来自当前 package.json 中已存在的脚本名称；脚本内容需自行核对");
    }
  }
  if(files.has("Cargo.toml"))add("Rust","cargo build","需要 Rust 工具链；构建可能联网");
  if(files.has("go.mod"))add("Go","go build ./...","需要 Go 工具链；构建可能联网");
  return commands;
}
