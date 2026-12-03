// En Windows, sin la ventana negra de consola al abrir la app (solo en la versión final)
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    lsa_lib::run()
}
