fn main() {
    println!("cargo:rerun-if-changed=dist");
    if !std::path::Path::new("dist/index.html").exists() {
        if std::env::var("PROFILE").as_deref() == Ok("release") {
            panic!("Build the Web UI with npm ci && npm run build before packaging SDW.");
        }
        std::fs::create_dir_all("dist").unwrap();
        println!("cargo:warning=Run npm ci && npm run build to enable sdw ui");
    }
}
