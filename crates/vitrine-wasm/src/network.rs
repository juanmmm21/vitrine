//! La red, vista desde la máquina: las tramas que han pasado por la tarjeta, y la dirección y las
//! conexiones que el núcleo deja en memoria.

use abi::{MAX_SOCKETS, NetworkInfo, SocketInfo, SocketState};
use rv64_core::Machine;
use rv64_core::network::{Direction, Passage};
use serde::Serialize;
use tcpip::{Content, MacAddress, describe};

use crate::calls::printable;

const VISIBLE_PACKETS: usize = 60;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum PacketKind {
    /// Pregunta si una dirección está libre.
    Probe,
    /// Se queda con una dirección.
    Claim,
    /// Pregunta quién tiene una dirección.
    WhoHas,
    /// Contesta que es suya.
    IsAt,
    Ping,
    Pong,
    /// Quiere hablar con un puerto.
    Call,
    /// Acepta.
    Accept,
    Data,
    /// Solo dice hasta dónde le ha llegado.
    Received,
    /// No va a mandar nada más.
    End,
    /// Corta, o no hay nadie en ese puerto.
    Refuse,
    Unknown,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Packet {
    /// En tics de la máquina.
    pub time: u64,
    pub is_sent: bool,
    pub kind: PacketKind,
    /// La dirección por la que se pregunta, el puerto al que se llama o lo que lleva dentro.
    pub detail: String,
    pub source: String,
    pub target: String,
    /// Lo que mide entera.
    pub length: usize,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Connection {
    /// Cero si el programa ya la ha soltado.
    pub process: u64,
    pub state: &'static str,
    pub local_port: u16,
    pub remote: Option<String>,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NetworkView {
    /// Nada mientras la busca.
    pub address: Option<String>,
    pub connections: Vec<Connection>,
    /// La más reciente al final.
    pub packets: Vec<Packet>,
}

/// `published` es la dirección de `NETWORK` en el núcleo.
pub(crate) fn look(machine: &Machine, published: u64) -> NetworkView {
    let Some(card) = machine.bus.network() else {
        return NetworkView::default();
    };
    let info = machine.bus.ram(published, NetworkInfo::SIZE);
    let info = info
        .and_then(|bytes| bytes.first_chunk())
        .and_then(NetworkInfo::from_bytes);
    let sockets = machine.bus.ram(
        published + NetworkInfo::SIZE as u64,
        SocketInfo::SIZE * MAX_SOCKETS,
    );
    let (sockets, _) = sockets.unwrap_or_default().as_chunks();
    let mac = info.map(|info| info.mac);
    let mut packets: Vec<Packet> = card
        .passages()
        .rev()
        .filter_map(|passage| packet(passage, mac))
        .take(VISIBLE_PACKETS)
        .collect();
    packets.reverse();
    NetworkView {
        address: info
            .and_then(|info| info.address)
            .map(|address| address.to_string()),
        connections: sockets
            .iter()
            .map(SocketInfo::from_bytes)
            .filter(|socket| socket.state != SocketState::Free)
            .map(|socket| Connection {
                process: socket.process,
                state: socket.state.name(),
                local_port: socket.local_port,
                remote: socket
                    .remote_address
                    .map(|address| format!("{address}:{}", socket.remote_port)),
            })
            .collect(),
        packets,
    }
}

/// Nada si no es para este ordenador: por el cable pasa también lo que hablan los demás entre sí.
fn packet(passage: &Passage, mac: Option<MacAddress>) -> Option<Packet> {
    let is_sent = passage.direction == Direction::Sent;
    let description = describe(&passage.start)?;
    let is_ours = |target| target == MacAddress::BROADCAST || Some(target) == mac;
    if !is_sent && !is_ours(description.target_mac) {
        return None;
    }
    let mut source = description.source_mac.to_string();
    let mut target = description.target_mac.to_string();
    let (kind, detail) = match description.content {
        Content::Probe { address } => (PacketKind::Probe, address.to_string()),
        Content::Claim { address } => (PacketKind::Claim, address.to_string()),
        Content::WhoHas { address, .. } => (PacketKind::WhoHas, address.to_string()),
        Content::IsAt { address, .. } => (PacketKind::IsAt, address.to_string()),
        Content::Echo {
            source: from,
            target: to,
            is_answer,
            sequence,
        } => {
            (source, target) = (from.to_string(), to.to_string());
            let kind = if is_answer {
                PacketKind::Pong
            } else {
                PacketKind::Ping
            };
            (kind, sequence.to_string())
        }
        Content::Tcp {
            source: from,
            target: to,
            source_port,
            target_port,
            syn,
            ack,
            fin,
            rst,
            length,
            payload,
            ..
        } => {
            source = format!("{from}:{source_port}");
            target = format!("{to}:{target_port}");
            if rst {
                (PacketKind::Refuse, String::new())
            } else if syn && ack {
                (PacketKind::Accept, String::new())
            } else if syn {
                (PacketKind::Call, target_port.to_string())
            } else if length > 0 {
                (PacketKind::Data, printable(payload, length as u64))
            } else if fin {
                (PacketKind::End, String::new())
            } else {
                (PacketKind::Received, String::new())
            }
        }
        Content::Unknown => (PacketKind::Unknown, String::new()),
    };
    Some(Packet {
        time: passage.time,
        is_sent,
        kind,
        detail,
        source,
        target,
        length: passage.length,
    })
}
