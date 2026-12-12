use std::env;
use std::path::PathBuf;
use std::process::Command;

fn main() {
    let manifest_dir = PathBuf::from(env::var("CARGO_MANIFEST_DIR").expect("CARGO_MANIFEST_DIR"));
    let csrc_dir = manifest_dir.join("csrc");
    let out_dir = PathBuf::from(env::var("OUT_DIR").expect("OUT_DIR"));

    for file in [
        "d6_kangaroo_cpu.c",
        "d6_kangaroo_generic.c",
        "secp256k1_fe.h",
        "mont_multi.h",
        "d6_kangaroo_ffi.h",
    ] {
        println!("cargo:rerun-if-changed={}", csrc_dir.join(file).display());
    }

    let cc = env::var("CC").unwrap_or_else(|_| {
        if cfg!(target_os = "macos") {
            "clang".to_string()
        } else {
            "cc".to_string()
        }
    });
    let ar = env::var("AR").unwrap_or_else(|_| "ar".to_string());
    let use_native = env::var("D6_PORTABLE").is_err()
        && env::var("HOST").ok() == env::var("TARGET").ok();

    let sources = [
        ("d6_kangaroo_cpu.c", "d6_kangaroo_cpu.o"),
        ("d6_kangaroo_generic.c", "d6_kangaroo_generic.o"),
    ];

    let mut obj_paths = Vec::with_capacity(sources.len());
    for (src_name, obj_name) in sources {
        let src = csrc_dir.join(src_name);
        let obj = out_dir.join(obj_name);
        let mut cmd = Command::new(&cc);
        cmd.arg("-O3");
        if use_native {
            cmd.arg("-march=native");
        }
        let status = cmd
            .args([
                "-pthread",
                "-Wall",
                "-Wextra",
                "-Werror",
                "-DD6_KANGAROO_NO_MAIN",
                "-DD6_KANGAROO_FFI",
                "-c",
            ])
            .arg("-I")
            .arg(&csrc_dir)
            .arg(&src)
            .arg("-o")
            .arg(&obj)
            .status()
            .unwrap_or_else(|e| panic!("failed to spawn C compiler '{}': {}", cc, e));
        assert!(
            status.success(),
            "C compiler '{}' failed compiling {} (exit {:?})",
            cc,
            src.display(),
            status.code()
        );
        obj_paths.push(obj);
    }

    let archive = out_dir.join("libd6_kangaroo_ffi.a");
    let mut ar_cmd = Command::new(&ar);
    ar_cmd.arg("rcs").arg(&archive);
    for obj in &obj_paths {
        ar_cmd.arg(obj);
    }
    let status = ar_cmd
        .status()
        .unwrap_or_else(|e| panic!("failed to spawn archiver '{}': {}", ar, e));
    assert!(
        status.success(),
        "archiver '{}' failed building {}",
        ar,
        archive.display()
    );

    println!("cargo:rustc-link-search=native={}", out_dir.display());
    println!("cargo:rustc-link-lib=static=d6_kangaroo_ffi");
    println!("cargo:rustc-link-lib=pthread");
    println!("cargo:rustc-link-lib=m");
}
