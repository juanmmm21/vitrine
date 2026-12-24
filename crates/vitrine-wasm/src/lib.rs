//! El ordenador de Vitrine para el navegador: la máquina, el núcleo dentro y lo que se ve al
//! mirarlos. La lógica está en `computer`; aquí solo se traduce a JavaScript.

mod calls;
mod computer;
mod disk;
mod memory;
mod watch;

use serde::Serialize;
use wasm_bindgen::prelude::*;

pub use calls::{Call, CallKind};
pub use computer::{Computer, ComputerError, Pace, Power, View};
pub use disk::{BlockKind, BlockView, DiskView, FileView, Touch};
pub use memory::{Frame, FrameUse, MemoryView, Region};
pub use watch::{ProcessView, Turn};

#[wasm_bindgen(js_name = Computer)]
pub struct JsComputer(Computer);

#[wasm_bindgen(js_class = Computer)]
impl JsComputer {
    /// Enciende la máquina con ese núcleo y ese disco.
    #[wasm_bindgen(constructor)]
    pub fn new(kernel: &[u8], disk: Vec<u8>) -> Result<JsComputer, JsError> {
        Ok(JsComputer(Computer::new(kernel, disk)?))
    }

    /// Avanza hasta `ticks` del reloj de la máquina sin pasar de `max_steps`. Dormida, el tiempo
    /// pasa sin gastar pasos. Devuelve si le ha faltado para llegar.
    pub fn advance(&mut self, ticks: f64, max_steps: f64) -> bool {
        self.0.advance(ticks as u64, max_steps as u64) == Pace::Behind
    }

    /// El reloj de la máquina, en tics.
    pub fn time(&self) -> f64 {
        self.0.time() as f64
    }

    #[wasm_bindgen(js_name = isOn)]
    pub fn is_on(&self) -> bool {
        self.0.power() == Power::On
    }

    #[wasm_bindgen(js_name = typeIn)]
    pub fn type_in(&mut self, bytes: &[u8]) {
        self.0.type_in(bytes);
    }

    /// Lo que mide la terminal, para los programas que la usan entera.
    #[wasm_bindgen(js_name = setTerminalSize)]
    pub fn set_terminal_size(&mut self, rows: u16, columns: u16) {
        self.0.set_terminal_size(rows, columns);
    }

    pub fn step(&mut self) {
        self.0.step();
    }

    #[wasm_bindgen(js_name = nextEvent)]
    pub fn next_event(&mut self) {
        self.0.next_event();
    }

    #[wasm_bindgen(js_name = previousEvent)]
    pub fn previous_event(&mut self) {
        self.0.previous_event();
    }

    #[wasm_bindgen(js_name = goTo)]
    pub fn go_to(&mut self, step: f64) {
        self.0.go_to(step as u64);
    }

    /// Lo escrito en la terminal desde `start`, contando desde que se encendió.
    pub fn printed(&self, start: f64) -> Vec<u8> {
        self.0.printed(start as usize).to_vec()
    }

    pub fn view(&self) -> Result<JsValue, JsError> {
        to_js(&self.0.view())
    }

    pub fn memory(&self) -> Result<JsValue, JsError> {
        to_js(&self.0.memory())
    }

    pub fn disk(&self) -> Result<JsValue, JsError> {
        to_js(&self.0.disk())
    }

    /// Lo que queda en el disco si se corta la corriente ahora, para volver a encender con él.
    #[wasm_bindgen(js_name = diskAfterPowerCut)]
    pub fn disk_after_power_cut(&self) -> Vec<u8> {
        self.0.disk_after_power_cut()
    }
}

fn to_js(value: &impl Serialize) -> Result<JsValue, JsError> {
    serde_wasm_bindgen::to_value(value).map_err(|error| JsError::new(&error.to_string()))
}
