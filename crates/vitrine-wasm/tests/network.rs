//! Dos ordenadores en el mismo cable. Hay que pasar antes `scripts/build-system.sh`.

#![allow(clippy::unwrap_used)]

use std::path::PathBuf;

use vitrine_wasm::{Computer, NetworkView, PacketKind};

const STEPS: u64 = 1_000_000_000;
const MILLISECOND: u64 = 10_000;

fn published(name: &str) -> Vec<u8> {
    let public = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../web/public");
    std::fs::read(public.join(name)).unwrap()
}

fn screen(computer: &Computer) -> String {
    String::from_utf8_lossy(computer.printed(0)).replace("\r\n", "\n")
}

struct Lan(Vec<Computer>);

impl Lan {
    /// Se encienden de uno en uno, para que cada uno tenga la dirección de su posición.
    fn new(count: u8) -> Lan {
        let mut lan = Lan(Vec::new());
        for number in 1..=count {
            let mac = [2, 0, 0, 0, 0, number];
            let computer = Computer::new(&published("kernel.elf"), published("disk.img"), mac);
            lan.0.push(computer.unwrap());
            lan.pass(3000);
        }
        lan
    }

    fn pass(&mut self, milliseconds: u64) {
        for _ in 0..milliseconds {
            for index in 0..self.0.len() {
                self.0[index].advance(MILLISECOND, STEPS);
                self.carry(index);
            }
        }
    }

    fn carry(&mut self, from: usize) {
        for frame in self.0[from].take_frames() {
            for (index, computer) in self.0.iter_mut().enumerate() {
                if index != from {
                    computer.receive_frame(&frame);
                }
            }
        }
    }

    fn type_in(&mut self, index: usize, keys: &str) {
        self.0[index].type_in(keys.as_bytes());
        self.pass(100);
    }
}

fn shapes(view: &NetworkView) -> Vec<(bool, PacketKind, &str)> {
    let packets = view.packets.iter();
    packets
        .map(|packet| (packet.is_sent, packet.kind, packet.detail.as_str()))
        .collect()
}

#[test]
fn it_asks_for_an_address_before_taking_it() {
    let mut computer =
        Computer::new(&published("kernel.elf"), published("disk.img"), [2; 6]).unwrap();
    assert_eq!(computer.network(), NetworkView::default());
    computer.advance(50 * MILLISECOND, STEPS);
    assert_eq!(computer.network().address, None);
    computer.advance(3000 * MILLISECOND, STEPS);
    let view = computer.network();
    assert_eq!(view.address.as_deref(), Some("10.0.0.1"));
    let shapes = shapes(&view);
    assert_eq!(shapes[0], (true, PacketKind::Probe, "10.0.0.1"));
    assert_eq!(
        *shapes.last().unwrap(),
        (true, PacketKind::Claim, "10.0.0.1")
    );
    assert_eq!(computer.take_frames().len(), shapes.len());
}

#[test]
fn a_conversation_is_seen_from_both_sides() {
    let mut lan = Lan::new(2);
    lan.type_in(0, "chat\r");
    let waiting = &lan.0[0].network().connections;
    assert_eq!(
        (waiting[0].state, waiting[0].local_port),
        ("listening", 4000)
    );
    let shell_and_chat = lan.0[0].view().processes;
    assert_eq!(shell_and_chat[1].state, "network");
    lan.type_in(1, "chat 10.0.0.1\r");
    lan.type_in(1, "¿estás?\r");
    assert!(screen(&lan.0[0]).contains("10.0.0.2: ¿estás?\n"));

    let caller = lan.0[1].network();
    let talk = &caller.connections[0];
    assert_eq!(talk.state, "connected");
    assert_eq!(talk.remote.as_deref(), Some("10.0.0.1:4000"));
    assert_eq!(talk.process, lan.0[1].view().processes[1].id);
    let shapes_of_caller = shapes(&caller);
    let asked = shapes_of_caller
        .iter()
        .position(|shape| shape.1 == PacketKind::WhoHas)
        .unwrap();
    let expected = [
        (true, PacketKind::WhoHas, "10.0.0.1"),
        (false, PacketKind::IsAt, "10.0.0.1"),
        (true, PacketKind::Call, "4000"),
        (false, PacketKind::Accept, ""),
        (true, PacketKind::Received, ""),
        (true, PacketKind::Data, "\"¿estás?↵\""),
    ];
    assert_eq!(shapes_of_caller[asked..asked + 6], expected);
    let packet = &caller.packets[asked + 5];
    assert!(packet.source.starts_with("10.0.0.2:"));
    assert_eq!(packet.target, "10.0.0.1:4000");
    // Lo mismo, al revés.
    let listener = lan.0[0].network();
    assert!(shapes(&listener).contains(&(false, PacketKind::Data, "\"¿estás?↵\"")));

    let calls = lan.0[1].view().calls;
    let call = |name: &str| calls.iter().find(|call| call.name == name).unwrap();
    assert_eq!(call("connect").arguments, "10.0.0.1:4000");
    assert!(call("connect").result.as_deref().unwrap().starts_with('#'));
    assert!(call("send").arguments.ends_with(", \"¿estás?↵\""));
    assert_eq!(call("send").result.as_deref(), Some("10"));
    let calls = lan.0[0].view().calls;
    let accept = calls.iter().find(|call| call.name == "accept").unwrap();
    assert!(accept.arguments.starts_with('#'));

    lan.type_in(1, "\x03");
    assert!(screen(&lan.0[0]).ends_with("10.0.0.2 has left.\n/home $ "));
    let end = lan.0[1].network();
    assert!(shapes(&end).contains(&(true, PacketKind::End, "")));
}

#[test]
fn ping_and_refusals_are_told_apart() {
    let mut lan = Lan::new(2);
    lan.type_in(1, "ping 10.0.0.1\r");
    lan.pass(3000);
    lan.type_in(1, "chat 10.0.0.1\r");
    let view = lan.0[1].network();
    let kinds: Vec<_> = shapes(&view)
        .iter()
        .map(|shape| (shape.0, shape.1))
        .collect();
    let count = |wanted| kinds.iter().filter(|kind| **kind == wanted).count();
    assert_eq!(count((true, PacketKind::Ping)), 4);
    assert_eq!(count((false, PacketKind::Pong)), 4);
    assert_eq!(count((false, PacketKind::Refuse)), 1);
    let calls = lan.0[1].view().calls;
    let ping = calls.iter().find(|call| call.name == "ping").unwrap();
    assert_eq!(ping.arguments, "10.0.0.1");
    assert!(ping.result.as_deref().unwrap().ends_with(" µs"));
}

#[test]
fn what_others_say_to_each_other_is_not_shown() {
    let mut lan = Lan::new(3);
    let before = lan.0[2].network().packets.len();
    lan.type_in(0, "ping 10.0.0.2\r");
    let view = lan.0[2].network();
    // La pregunta es para todos; lo demás, no.
    assert_eq!(
        shapes(&view)[before..],
        [(false, PacketKind::WhoHas, "10.0.0.2")]
    );
}

#[test]
fn going_back_takes_the_network_back_and_sends_nothing_twice() {
    let mut lan = Lan::new(2);
    let before = lan.0[1].view().step;
    let seen = lan.0[1].network();
    lan.type_in(1, "ping 10.0.0.1\r");
    let after = lan.0[1].network();
    assert_ne!(seen, after);
    let end = lan.0[1].view().step;
    lan.0[1].go_to(before);
    assert_eq!(lan.0[1].network(), seen);
    lan.0[1].go_to(end);
    assert_eq!(lan.0[1].network(), after);
    assert!(lan.0[1].take_frames().is_empty());
    // Desde atrás, lo que llega empieza otra historia.
    lan.0[1].go_to(before);
    lan.0[1].receive_frame(&[0xff; 60]);
    lan.type_in(1, "\r");
    lan.type_in(0, "ping 10.0.0.2\r");
    assert!(screen(&lan.0[0]).contains("10.0.0.2 answers in"));
    assert!(!screen(&lan.0[1]).contains("ping"));
    let turns = lan.0[1].view().turns;
    assert!(!turns.is_empty() && turns.iter().all(|turn| turn.program == "shell"));
}

#[test]
fn switched_off_it_answers_nobody() {
    let mut lan = Lan::new(2);
    lan.type_in(1, "exit\r");
    let view = lan.0[1].view();
    let seen = lan.0[1].network();
    lan.type_in(0, "ping 10.0.0.2\r");
    lan.pass(3000);
    assert!(screen(&lan.0[0]).contains("no computer has that address"));
    assert_eq!(lan.0[1].view(), view);
    assert_eq!(lan.0[1].network(), seen);
}
