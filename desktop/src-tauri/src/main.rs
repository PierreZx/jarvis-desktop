//! Jarvis — casca desktop (Tauri 2).
//!
//! Janela transparente, sem bordas, sempre no topo, com o olho de partículas.
//! Toda a comunicação com o backend de voz passa pela ponte HTTP local em Rust
//! (apenas biblioteca padrão): o WebView nunca fala direto com a rede —
//! conversa por IPC com os comandos abaixo. O backend continua intacto.
//!
//! SEGURANÇA CONTRA TRAVAMENTO (não remover):
//! - A onda é clique-através PERMANENTE, reafirmado a cada segundo.
//! - O chat em tela cheia NÃO é always-on-top; só o olho (modo compacto) é.
//! - Vigia nativo: o JS bate a cada 3 s; ~2 min sem batimento com janela
//!   interativa → o Rust força o modo passivo e fecha o chat, sem o JS.
//! - Atalho Ctrl+Alt+Shift+J registrado em Win32 bruto, numa thread própria:
//!   1 toque oculta todas as janelas; toque duplo (até 2 s) encerra o processo.
//!   Funciona mesmo com event loop, WebView, shaders e backend mortos.

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri_plugin_global_shortcut::GlobalShortcutExt;
use tauri::{
    AppHandle, Emitter, LogicalSize, Manager, PhysicalPosition, PhysicalRect, PhysicalSize,
    Position, Size, State,
};

const HOST: &str = "127.0.0.1";
const PORTA_PADRAO: u16 = 8787;
const PORTA_INSTANCIA: u16 = 8791;

/// Só reserva loopback; não aceita clientes nem conecta a serviços.
fn reservar_instancia(porta: u16) -> std::io::Result<TcpListener> {
    TcpListener::bind((HOST, porta))
}

struct GuardaInstancia { _listener: TcpListener }
struct EstadoAtalho(AtomicBool);

/// Uma tentativa imediata e até seis novas tentativas; falhar não mata a bandeja.
fn registrar_com_retentativas(
    mut registrar: impl FnMut() -> Result<(), String>,
    mut esperar: impl FnMut(),
) -> bool {
    for tentativa in 0..=6 {
        if tentativa > 0 { esperar(); }
        match registrar() {
            Ok(()) => return true,
            Err(erro) => eprintln!("atalho Ctrl+Alt+J indisponível ({}/7): {erro}; use Alternar modo na bandeja", tentativa + 1),
        }
    }
    false
}

/// Porta do backend de voz (8787 real; 8788 no simulador, via JARVIS_BACKEND_PORTA).
struct BackendPorta(u16);

/// Modo da janela: verdadeiro = passivo (clique-através ligado).
struct ModoPassivo(AtomicBool);

// Ocultação automática não deve desfazer a escolha feita pela bandeja.
struct VisibilidadeOnda {
    desejada: bool,
    tela_cheia: bool,
}

struct EstadoOnda(std::sync::Mutex<VisibilidadeOnda>);

/// Retângulos físicos (esquerda, topo, direita, inferior), não áreas úteis.
#[cfg(any(windows, test))]
fn tela_cheia_de_terceiro(
    hwnd_nossos: &[isize],
    hwnd_fg: isize,
    rect_monitor: (i64, i64, i64, i64),
    rect_fg: (i64, i64, i64, i64),
) -> bool {
    hwnd_fg != 0 && !hwnd_nossos.contains(&hwnd_fg) && rect_fg == rect_monitor
}

/// Chamado na thread principal (inclusive pelas notificações do guardião).
fn atualizar_visibilidade_onda(
    app: &AppHandle,
    desejada: Option<bool>,
    tela_cheia: Option<bool>,
) -> Result<(), String> {
    // Emergência em curso: nada reexibe janelas por conta própria.
    if app
        .try_state::<Silencio>()
        .is_some_and(|s| s.0.load(Ordering::SeqCst))
    {
        return Ok(());
    }
    let estado = app.state::<EstadoOnda>();
    let mut onda = estado.0.lock().map_err(|erro| erro.to_string())?;
    if let Some(desejada) = desejada {
        onda.desejada = desejada;
    }
    if let Some(tela_cheia) = tela_cheia {
        onda.tela_cheia = tela_cheia;
    }
    let visivel = onda.desejada && !onda.tela_cheia;
    let janela = app
        .get_webview_window("onda")
        .ok_or_else(|| "janela onda indisponível".to_string())?;
    if janela.is_visible().map_err(|erro| erro.to_string())? != visivel {
        if visivel {
            janela.show().map_err(|erro| erro.to_string())?;
            // Fora do chat, reafirma a principal acima da onda: duas janelas
            // always-on-top ficam empilhadas pela ordem de ativação, e a onda
            // recém-exibida subiria sobre o olho. No chat em tela cheia as
            // duas ficam intencionalmente abaixo de outros aplicativos.
            if !chat_em_tela_cheia(app) {
                if let Some(principal) = app.get_webview_window("principal") {
                    let _ = principal.set_always_on_top(true);
                }
            }
        } else {
            janela.hide().map_err(|erro| erro.to_string())?;
        }
        let _ = app.emit("jarvis:onda", serde_json::json!({ "visivel": visivel }));
    }
    Ok(())
}

fn alternar_onda(app: &AppHandle) -> Result<(), String> {
    let desejada = !app
        .state::<EstadoOnda>()
        .0
        .lock()
        .map_err(|erro| erro.to_string())?
        .desejada;
    atualizar_visibilidade_onda(app, Some(desejada), None)
}

// ---------------------------------------------------------------- emergência

/// Silêncio: enquanto ativo, nenhuma atualização automática de visibilidade
/// acontece (guardiã de tela cheia e retomadas do chat). Definido pela
/// emergência para que nada reexiba janelas por conta própria; limpo ao
/// restaurar (bandeja "Restaurar / Interagir" ou Ctrl+Alt+J).
struct Silencio(AtomicBool);

/// Último batimento do WebView da janela principal, em ms desde a época.
/// Prova de vida: a vigilância nativa só age quando ele para de chegar.
struct Batimento(AtomicU64);

fn agora_milis() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

/// Chamadas Win32 da emergência. Ficam fora do Tauri de propósito: as APIs de
/// janela do tao/tauri executam na thread do event loop (`execute_in_thread`)
/// e travariam junto com ele se o loop morresse. ShowWindowAsync é a mesma
/// via do Gerenciador de Tarefas: funciona até quando a janela não responde.
#[cfg(windows)]
mod win32 {
    use std::ffi::c_void;

    pub const SW_HIDE: i32 = 0;
    pub const MOD_ALT: u32 = 0x0001;
    pub const MOD_CONTROL: u32 = 0x0002;
    pub const MOD_SHIFT: u32 = 0x0004;
    pub const MOD_NOREPEAT: u32 = 0x4000; // evita repetição de tecla virar toque duplo
    pub const WM_HOTKEY: u32 = 0x0312;
    pub const VK_J: u32 = 0x4A;
    pub const ID_ATALHO: i32 = 1;

    #[repr(C)]
    #[derive(Default)]
    pub struct Msg {
        pub hwnd: *mut c_void,
        pub message: u32,
        pub wparam: usize,
        pub lparam: isize,
        pub tempo: u32,
        pub ponto_x: i32,
        pub ponto_y: i32,
    }

    #[link(name = "user32")]
    extern "system" {
        pub fn RegisterHotKey(hwnd: *mut c_void, id: i32, modificadores: u32, tecla: u32) -> i32;
        pub fn UnregisterHotKey(hwnd: *mut c_void, id: i32) -> i32;
        pub fn GetMessageW(msg: *mut Msg, hwnd: *mut c_void, minimo: u32, maximo: u32) -> i32;
        pub fn ShowWindowAsync(hwnd: *mut c_void, comando: i32) -> i32;
        pub fn IsWindowVisible(hwnd: *mut c_void) -> i32;
        pub fn EnumWindows(
            retorno: unsafe extern "system" fn(hwnd: *mut c_void, param: *mut c_void) -> i32,
            param: *mut c_void,
        ) -> i32;
        pub fn GetWindowThreadProcessId(hwnd: *mut c_void, pid: *mut u32) -> u32;
    }

    #[link(name = "kernel32")]
    extern "system" {
        pub fn TerminateProcess(handle: *mut c_void, codigo: u32) -> i32;
        pub fn GetCurrentProcess() -> *mut c_void;
    }

    struct Coleta {
        pid: u32,
        hwnds: Vec<*mut c_void>,
    }

    unsafe extern "system" fn coletar(hwnd: *mut c_void, param: *mut c_void) -> i32 {
        let coleta = &mut *(param as *mut Coleta);
        let mut pid = 0u32;
        GetWindowThreadProcessId(hwnd, &mut pid);
        if pid == coleta.pid {
            coleta.hwnds.push(hwnd);
        }
        1 // continuar a enumeração
    }

    /// Todas as janelas de topo deste processo, por EnumWindows: independe
    /// completamente do estado interno do Tauri.
    pub fn janelas_do_processo() -> Vec<*mut c_void> {
        let mut coleta = Coleta {
            pid: std::process::id(),
            hwnds: Vec::new(),
        };
        unsafe {
            EnumWindows(coletar, &mut coleta as *mut Coleta as *mut c_void);
        }
        coleta.hwnds
    }

    /// Oculta todas as janelas do processo e devolve `true` se todas sumiram
    /// da tela. Janela travada pode ignorar o pedido: aí devolvemos `false`.
    pub fn ocultar_todas() -> bool {
        let hwnds = janelas_do_processo();
        for &hwnd in &hwnds {
            unsafe { ShowWindowAsync(hwnd, SW_HIDE) };
        }
        std::thread::sleep(std::time::Duration::from_millis(600));
        hwnds.iter().all(|&hwnd| unsafe { IsWindowVisible(hwnd) == 0 })
    }

    pub fn terminar_processo() {
        unsafe { TerminateProcess(GetCurrentProcess(), 0) };
    }
}

/// Força o modo passivo (clique-através) na janela principal, sem validações:
/// usado pela emergência e pela vigilância, onde o desktop volta a ser o
/// dono dos cliques a qualquer custo.
fn forcar_modo_passivo(app: &AppHandle) {
    if let Some(janela) = app.get_webview_window("principal") {
        let _ = janela.set_ignore_cursor_events(true);
    }
    app.state::<ModoPassivo>().0.store(true, Ordering::SeqCst);
    let _ = app.emit("jarvis:modo", true);
}

/// Oculta TODAS as janelas do Jarvis imediatamente. Não depende de WebView,
/// shaders, WebGL, chat, backend nem do event loop: usa Win32 bruto e, se
/// alguma janela travada ignorar a ocultação, encerra o processo. As APIs
/// do Tauri são evitadas ANTES do hide: elas executam na thread do event
/// loop (execute_in_thread) e travariam junto com ele.
fn emergencia_acao(app: &AppHandle) {
    app.state::<ModoPassivo>().0.store(true, Ordering::SeqCst);
    if let Some(silencio) = app.try_state::<Silencio>() {
        silencio.0.store(true, Ordering::SeqCst);
    }

    #[cfg(windows)]
    let ocultou = win32::ocultar_todas();
    #[cfg(not(windows))]
    let ocultou = {
        let mut ok = true;
        for rotulo in ["principal", "onda"] {
            if let Some(janela) = app.get_webview_window(rotulo) {
                ok &= janela.hide().is_ok();
            }
        }
        ok
    };

    if ocultou {
        eprintln!("[EMERGÊNCIA] Janelas do Jarvis ocultadas. Bandeja > 'Restaurar / Interagir' reexibe; Ctrl+Alt+J também funciona.");
        // Melhor-esforço, SEM bloquear esta thread no event loop (que pode
        // estar morto): o despacho é assíncrono e o desktop já está livre.
        let despacho = app.clone();
        let _ = app.run_on_main_thread(move || {
            if let Some(janela) = despacho.get_webview_window("principal") {
                let _ = janela.set_ignore_cursor_events(true);
            }
            let _ = despacho.emit("jarvis:modo", true);
        });
    } else {
        eprintln!("[EMERGÊNCIA] Janelas não responderam à ocultação; encerrando o processo para liberar o desktop.");
        #[cfg(windows)]
        win32::terminar_processo();
        #[cfg(not(windows))]
        std::process::exit(1);
    }
}

/// Atalho de emergência em Win32 puro, numa thread com fila de mensagens
/// própria: se o event loop, o WebView ou o backend morrerem, ele continua.
/// 1 toque = oculta tudo; toque duplo em até 2 s = encerra o processo.
#[cfg(windows)]
fn iniciar_atalho_emergencia(app: AppHandle) {
    std::thread::spawn(move || {
        let mut registrado = false;
        for tentativa in 1..=3 {
            if tentativa > 1 {
                std::thread::sleep(Duration::from_secs(3));
            }
            let ok = unsafe {
                win32::RegisterHotKey(
                    std::ptr::null_mut(),
                    win32::ID_ATALHO,
                    win32::MOD_CONTROL | win32::MOD_ALT | win32::MOD_SHIFT | win32::MOD_NOREPEAT,
                    win32::VK_J,
                ) != 0
            };
            if ok {
                registrado = true;
                break;
            }
            eprintln!(
                "atalho de emergência Ctrl+Alt+Shift+J indisponível ({tentativa}/3): combinação em uso por outro programa"
            );
        }
        if !registrado {
            eprintln!("[EMERGÊNCIA] sem atalho ativo: use a bandeja > 'Emergência: Ocultar tudo'.");
            return;
        }
        eprintln!("[EMERGÊNCIA] atalho ativo: Ctrl+Alt+Shift+J oculta tudo; toque duplo em até 2 s encerra o Jarvis.");
        let mut msg = win32::Msg::default();
        let mut ultima_pressao: Option<std::time::Instant> = None;
        loop {
            let resultado = unsafe { win32::GetMessageW(&mut msg, std::ptr::null_mut(), 0, 0) };
            if resultado <= 0 {
                break;
            }
            if msg.message == win32::WM_HOTKEY && msg.wparam == win32::ID_ATALHO as usize {
                let agora = std::time::Instant::now();
                let duplo = ultima_pressao
                    .is_some_and(|anterior| agora.duration_since(anterior) < Duration::from_secs(2));
                ultima_pressao = Some(agora);
                if duplo {
                    eprintln!("[EMERGÊNCIA] segundo toque: encerrando o Jarvis completamente.");
                    win32::terminar_processo();
                }
                emergencia_acao(&app);
            }
        }
        unsafe { win32::UnregisterHotKey(std::ptr::null_mut(), win32::ID_ATALHO) };
    });
}

/// Fecha o chat (restaura a geometria compacta) sem depender do JavaScript.
/// Usado pelo comando normal e pela vigilância quando a interface congela.
fn fechar_chat_interno(app: &AppHandle) -> Result<(), String> {
    let janela = app
        .get_webview_window("principal")
        .ok_or_else(|| "janela principal indisponível".to_string())?;
    let anterior = app
        .state::<EstadoChat>()
        .0
        .lock()
        .map_err(|erro| erro.to_string())?
        .anterior;
    if let Some(anterior) = anterior {
        let tamanho = janela.set_size(Size::Physical(anterior.size));
        let posicao = janela.set_position(Position::Physical(anterior.position));
        if tamanho.is_err() || posicao.is_err() {
            eprintln!("chat: restauração física incompleta; recuperando preferências compactas");
            let mut preferencias = app
                .state::<EstadoPreferencias>()
                .0
                .lock()
                .map_err(|erro| erro.to_string())?
                .clone();
            aplicar_preferencias_inicio(&janela, &mut preferencias)?;
        }
        app.state::<EstadoChat>()
            .0
            .lock()
            .map_err(|erro| erro.to_string())?
            .anterior = None;
    }
    // De volta ao olho: as duas janelas voltam ao always-on-top do modo passivo.
    if let Some(onda) = app.get_webview_window("onda") {
        let _ = onda.set_always_on_top(true);
    }
    let _ = janela.set_always_on_top(true);
    Ok(())
}

/// Vigia a interface: se a janela principal estiver interativa (modo não
/// passivo) sem nenhum batimento do JavaScript por duas verificações seguidas
/// (~2 min), o Rust devolve o controle ao desktop sem esperar o WebView.
/// Duas verificações evitam falso positivo ao acordar do sono do sistema.
fn iniciar_vigia_interface(app: AppHandle) {
    std::thread::spawn(move || loop {
        std::thread::sleep(Duration::from_secs(10));
        if app
            .try_state::<Silencio>()
            .is_some_and(|s| s.0.load(Ordering::SeqCst))
        {
            continue; // emergência em curso: não mexer em nada
        }
        if app.state::<ModoPassivo>().0.load(Ordering::SeqCst) {
            continue; // passivo é clique-através: nunca bloqueia o desktop
        }
        let ultimo = app.state::<Batimento>().0.load(Ordering::SeqCst);
        let congelada = ultimo != 0
            && agora_milis().saturating_sub(ultimo) > 120_000;
        if !congelada {
            continue;
        }
        let em_chat = app
            .try_state::<EstadoChat>()
            .and_then(|estado| estado.0.try_lock().ok().map(|g| !g.permite_salvar()))
            .unwrap_or(false);
        eprintln!(
            "[VIGIA] interface interativa sem batimento há mais de 2 min{}; devolvendo o desktop ao usuário",
            if em_chat { " com o chat aberto" } else { "" }
        );
        let recuperar = app.clone();
        if app
            .run_on_main_thread(move || recuperar_interface_travada(&recuperar, em_chat))
            .is_err()
        {
            break;
        }
    });
}

/// Recuperação no event loop: força o modo passivo e, se o chat estiver
/// aberto, fecha-o (geometria compacta). Se algo falhar, oculta a janela:
/// invisível é seguro; invisível e interativo não pode existir.
fn recuperar_interface_travada(app: &AppHandle, em_chat: bool) {
    forcar_modo_passivo(app);
    if em_chat {
        if let Err(erro) = fechar_chat_interno(app) {
            eprintln!("[VIGIA] fechamento do chat falhou ({erro}); ocultando a janela principal");
            if let Some(janela) = app.get_webview_window("principal") {
                let _ = janela.hide();
            }
        }
    }
    let _ = app.emit("jarvis:fechar-chat", ());
}

#[cfg(windows)]
fn iniciar_guarda_tela_cheia(app: AppHandle, monitor: PhysicalRect<i32, u32>) {
    #[repr(C)]
    #[derive(Default)]
    struct Rect {
        left: i32,
        top: i32,
        right: i32,
        bottom: i32,
    }

    #[link(name = "user32")]
    extern "system" {
        fn GetForegroundWindow() -> *mut std::ffi::c_void;
        fn GetWindowRect(hwnd: *mut std::ffi::c_void, rect: *mut Rect) -> i32;
    }

    let rect_monitor = (
        i64::from(monitor.position.x),
        i64::from(monitor.position.y),
        i64::from(monitor.position.x) + i64::from(monitor.size.width),
        i64::from(monitor.position.y) + i64::from(monitor.size.height),
    );
    std::thread::spawn(move || loop {
        std::thread::sleep(Duration::from_secs(1));
        if app.get_webview_window("onda").is_none() {
            break;
        }
        let nossos: Vec<isize> = app
            .webview_windows()
            .values()
            .filter_map(|janela| janela.hwnd().ok().map(|hwnd| hwnd.0 as isize))
            .collect();
        let mut rect = Rect::default();
        // SAFETY: assinaturas Win32 de user32; rect aponta para um RECT gravável.
        // HWND nulo/falha de leitura nunca são classificados como tela cheia.
        let tela_cheia = unsafe {
            let hwnd = GetForegroundWindow();
            !hwnd.is_null()
                && GetWindowRect(hwnd, &mut rect) != 0
                && tela_cheia_de_terceiro(
                    &nossos,
                    hwnd as isize,
                    rect_monitor,
                    (
                        i64::from(rect.left),
                        i64::from(rect.top),
                        i64::from(rect.right),
                        i64::from(rect.bottom),
                    ),
                )
        };
        let eventos_app = app.clone();
        // Não chamar show/hide sob um mutex na thread de polling: a bandeja
        // também usa esse estado e as operações de janela pertencem ao event loop.
        if app
            .run_on_main_thread(move || {
                if let Err(erro) = atualizar_visibilidade_onda(&eventos_app, None, Some(tela_cheia)) {
                    eprintln!("onda: {erro}");
                }
                // Cinto e suspensório: o clique-através da onda é PERMANENTE.
                // Nada (incluindo qualquer reset de estilo do WebView2) pode
                // deixar essa janela recebendo entrada.
                if let Some(onda) = eventos_app.get_webview_window("onda") {
                    let _ = onda.set_ignore_cursor_events(true);
                }
            })
            .is_err()
        {
            break;
        }
    });
}

fn configurar_onda(app: &AppHandle) -> Result<(), String> {
    let onda = app
        .get_webview_window("onda")
        .ok_or_else(|| "janela onda indisponível".to_string())?;
    // Permanente: nenhum caminho de ocultar/exibir altera o clique-através.
    onda.set_ignore_cursor_events(true)
        .map_err(|erro| erro.to_string())?;
    let monitor = onda
        .primary_monitor()
        .map_err(|erro| erro.to_string())?
        .ok_or_else(|| "monitor primário indisponível".to_string())?;
    onda.set_position(Position::Physical(*monitor.position()))
        .map_err(|erro| erro.to_string())?;
    onda.set_size(Size::Physical(*monitor.size()))
        .map_err(|erro| erro.to_string())?;
    let _ = app.emit("jarvis:onda", serde_json::json!({ "visivel": true }));

    // Ordem de empilhamento: o olho vive SEMPRE acima da onda (reafirma o
    // always-on-top da principal, que realça sobre a onda recém-posicionada).
    if let Some(principal) = app.get_webview_window("principal") {
        let _ = principal.set_always_on_top(true);
    }

    let principal = app
        .get_webview_window("principal")
        .ok_or_else(|| "janela principal indisponível".to_string())?;
    let posicao = principal.outer_position().map_err(|erro| erro.to_string())?;
    let tamanho = principal.outer_size().map_err(|erro| erro.to_string())?;
    let cx = f64::from(posicao.x) + f64::from(tamanho.width) / 2.0 - f64::from(monitor.position().x);
    let cy = f64::from(posicao.y) + f64::from(tamanho.height) / 2.0 - f64::from(monitor.position().y);
    let _ = app.emit("jarvis:abertura", serde_json::json!({ "cx": cx, "cy": cy }));

    #[cfg(windows)]
    iniciar_guarda_tela_cheia(
        app.clone(),
        PhysicalRect {
            position: *monitor.position(),
            size: *monitor.size(),
        },
    );
    Ok(())
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
enum TamanhoJanela {
    Compacto,
    Normal,
    Grande,
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
enum PosicaoJanela {
    Centro,
    InferiorEsquerdo,
    InferiorDireito,
    LateralEsquerda,
    LateralDireita,
    Personalizada,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
struct PreferenciasJanela {
    tamanho: TamanhoJanela,
    posicao: PosicaoJanela,
    x: i32,
    y: i32,
}

impl Default for PreferenciasJanela {
    fn default() -> Self {
        Self {
            tamanho: TamanhoJanela::Normal,
            posicao: PosicaoJanela::Centro,
            x: 0,
            y: 0,
        }
    }
}

struct EstadoPreferencias(std::sync::Mutex<PreferenciasJanela>);
struct CaminhoPreferencias(std::path::PathBuf);
struct SalvarGeometria(std::sync::Mutex<std::sync::mpsc::Sender<()>>);

/// Só memória: a geometria do aplicativo de chat NUNCA vai para as preferências.
#[derive(Default)]
struct GeometriaChat {
    anterior: Option<PhysicalRect<i32, u32>>,
}

impl GeometriaChat {
    fn capturar(&mut self, geometria: PhysicalRect<i32, u32>) {
        // Abrir duas vezes não substitui a janela compacta pelo monitor inteiro.
        if self.anterior.is_none() {
            self.anterior = Some(geometria);
        }
    }

    fn permite_salvar(&self) -> bool {
        self.anterior.is_none()
    }

    fn preferencias_ao_ocultar(&self, preferencias: &PreferenciasJanela) -> Option<PreferenciasJanela> {
        self.anterior.map(|compacta| {
            let mut salvas = preferencias.clone();
            salvas.x = compacta.position.x;
            salvas.y = compacta.position.y;
            salvas
        })
    }
}

struct EstadoChat(std::sync::Mutex<GeometriaChat>);

fn chat_em_tela_cheia(app: &AppHandle) -> bool {
    app.state::<EstadoChat>().0.lock()
        .map(|estado| !estado.permite_salvar())
        .unwrap_or(true) // Mutex envenenado: melhor não gravar geometria transitória.
}

#[tauri::command]
fn definir_chat_tela_cheia(app: AppHandle, aberto: bool) -> Result<(), String> {
    let janela = app.get_webview_window("principal")
        .ok_or_else(|| "janela principal indisponível".to_string())?;
    let estado = app.state::<EstadoChat>();
    if aberto {
        if chat_em_tela_cheia(&app) { return Ok(()); }
        salvar_geometria_atual(&app)?; // Debounce de um arraste pode ainda estar pendente.
        // Usa exatamente o monitor coberto pela onda, incluindo a barra de tarefas.
        let onda = app.get_webview_window("onda")
            .ok_or_else(|| "janela onda indisponível".to_string())?;
        let destino = PhysicalRect {
            position: onda.inner_position().map_err(|erro| erro.to_string())?,
            size: onda.inner_size().map_err(|erro| erro.to_string())?,
        };
        let anterior = PhysicalRect {
            position: janela.outer_position().map_err(|erro| erro.to_string())?,
            size: janela.inner_size().map_err(|erro| erro.to_string())?,
        };
        estado.0.lock().map_err(|erro| erro.to_string())?.capturar(anterior);
        // Não manter mutex durante operações Win32: notificações podem ser reentrantes.
        let resultado = janela.set_position(Position::Physical(destino.position))
            .and_then(|_| janela.set_size(Size::Physical(destino.size)));
        if let Err(erro) = resultado {
            // Restauração defensiva; se falhar, conserva a captura para nova tentativa.
            let _ = fechar_chat_interno(&app);
            return Err(erro.to_string());
        }
        let _ = atualizar_visibilidade_onda(&app, Some(true), Some(false));
        // Chat em tela cheia NÃO é always-on-top: uma janela congelada não
        // pode jamais ficar sobre os aplicativos do usuário. A onda acompanha
        // (mesmo nível), de modo que o conjunto desce junto ao se trocar de app.
        if let Some(onda) = app.get_webview_window("onda") {
            let _ = onda.set_always_on_top(false);
        }
        let _ = janela.set_always_on_top(false);
    } else {
        fechar_chat_interno(&app)?;
    }
    Ok(())
}

fn sair_chat_para_preset(app: &AppHandle) -> Result<(), String> {
    if chat_em_tela_cheia(app) {
        definir_chat_tela_cheia(app.clone(), false)?;
        let _ = app.emit("jarvis:fechar-chat", ());
    }
    Ok(())
}

fn dimensoes_logicas(tamanho: TamanhoJanela) -> (u32, u32) {
    match tamanho {
        TamanhoJanela::Compacto => (300, 300),
        TamanhoJanela::Normal => (520, 520),
        TamanhoJanela::Grande => (800, 800),
    }
}

fn limitar_posicao(
    posicao: PhysicalPosition<i32>,
    area: PhysicalRect<i32, u32>,
    janela: PhysicalSize<u32>,
) -> PhysicalPosition<i32> {
    let esquerda = i64::from(area.position.x);
    let topo = i64::from(area.position.y);
    let direita = esquerda + i64::from(area.size.width);
    let inferior = topo + i64::from(area.size.height);
    let max_x = (direita - i64::from(janela.width)).max(esquerda);
    let max_y = (inferior - i64::from(janela.height)).max(topo);

    PhysicalPosition::new(
        i64::from(posicao.x).clamp(esquerda, max_x) as i32,
        i64::from(posicao.y).clamp(topo, max_y) as i32,
    )
}

fn posicao_preset(
    preset: PosicaoJanela,
    area: PhysicalRect<i32, u32>,
    janela: PhysicalSize<u32>,
) -> PhysicalPosition<i32> {
    let esquerda = area.position.x;
    let topo = area.position.y;
    let max_x = (i64::from(esquerda) + i64::from(area.size.width)
        - i64::from(janela.width))
    .max(i64::from(esquerda)) as i32;
    let max_y = (i64::from(topo) + i64::from(area.size.height) - i64::from(janela.height))
        .max(i64::from(topo)) as i32;
    let centro_x = (i64::from(esquerda)
        + (i64::from(area.size.width) - i64::from(janela.width)).max(0) / 2)
        as i32;
    let centro_y = (i64::from(topo)
        + (i64::from(area.size.height) - i64::from(janela.height)).max(0) / 2)
        as i32;

    let posicao = match preset {
        PosicaoJanela::Centro => PhysicalPosition::new(centro_x, centro_y),
        PosicaoJanela::InferiorEsquerdo => PhysicalPosition::new(esquerda, max_y),
        PosicaoJanela::InferiorDireito => PhysicalPosition::new(max_x, max_y),
        PosicaoJanela::LateralEsquerda => PhysicalPosition::new(esquerda, centro_y),
        PosicaoJanela::LateralDireita => PhysicalPosition::new(max_x, centro_y),
        PosicaoJanela::Personalizada => PhysicalPosition::new(esquerda, topo),
    };
    limitar_posicao(posicao, area, janela)
}

fn parse_preferencias(json: Option<&str>) -> PreferenciasJanela {
    json.and_then(|conteudo| serde_json::from_str(conteudo).ok())
        .unwrap_or_default()
}

fn caminho_configuracao(app: &AppHandle) -> Result<std::path::PathBuf, String> {
    app.path()
        .app_config_dir()
        .map(|diretorio| diretorio.join("jarvis-window.json"))
        .map_err(|erro| erro.to_string())
}

fn gravar_preferencias(
    caminho: &std::path::Path,
    preferencias: &PreferenciasJanela,
) -> Result<(), String> {
    if let Some(diretorio) = caminho.parent() {
        std::fs::create_dir_all(diretorio).map_err(|erro| erro.to_string())?;
    }
    let json = serde_json::to_vec_pretty(preferencias).map_err(|erro| erro.to_string())?;
    std::fs::write(caminho, json).map_err(|erro| erro.to_string())
}

fn emitir_preferencias(app: &AppHandle, preferencias: &PreferenciasJanela) {
    let _ = app.emit("jarvis:janela", preferencias.clone());
}

fn carregar_preferencias(caminho: &std::path::Path) -> PreferenciasJanela {
    let json = std::fs::read_to_string(caminho).ok();
    parse_preferencias(json.as_deref())
}

fn area_util(janela: &tauri::WebviewWindow) -> Result<PhysicalRect<i32, u32>, String> {
    let monitor = janela
        .current_monitor()
        .map_err(|erro| erro.to_string())?
        .or(janela.primary_monitor().map_err(|erro| erro.to_string())?)
        .ok_or_else(|| "nenhum monitor disponível".to_string())?;
    Ok(*monitor.work_area())
}

fn tamanho_fisico(
    janela: &tauri::WebviewWindow,
    tamanho: TamanhoJanela,
) -> Result<PhysicalSize<u32>, String> {
    let (width, height) = dimensoes_logicas(tamanho);
    let escala = janela.scale_factor().map_err(|erro| erro.to_string())?;
    Ok(PhysicalSize::new(
        (f64::from(width) * escala).round() as u32,
        (f64::from(height) * escala).round() as u32,
    ))
}

fn posicao_das_preferencias(
    preferencias: &PreferenciasJanela,
    area: PhysicalRect<i32, u32>,
    tamanho: PhysicalSize<u32>,
) -> PhysicalPosition<i32> {
    if preferencias.posicao == PosicaoJanela::Personalizada {
        limitar_posicao(PhysicalPosition::new(preferencias.x, preferencias.y), area, tamanho)
    } else {
        posicao_preset(preferencias.posicao, area, tamanho)
    }
}

fn aplicar_preferencias_inicio(
    janela: &tauri::WebviewWindow,
    preferencias: &mut PreferenciasJanela,
) -> Result<(), String> {
    let (width, height) = dimensoes_logicas(preferencias.tamanho);
    janela
        .set_size(Size::Logical(LogicalSize::new(f64::from(width), f64::from(height))))
        .map_err(|erro| erro.to_string())?;
    let area = area_util(janela)?;
    let fisico = tamanho_fisico(janela, preferencias.tamanho)?;
    let posicao = posicao_das_preferencias(preferencias, area, fisico);
    janela
        .set_position(Position::Physical(posicao))
        .map_err(|erro| erro.to_string())?;
    preferencias.x = posicao.x;
    preferencias.y = posicao.y;
    Ok(())
}

fn definir_tamanho(app: &AppHandle, tamanho: TamanhoJanela) -> Result<(), String> {
    sair_chat_para_preset(app)?;
    let janela = app
        .get_webview_window("principal")
        .ok_or_else(|| "janela principal indisponível".to_string())?;
    let area = area_util(&janela)?;
    let (width, height) = dimensoes_logicas(tamanho);
    janela
        .set_size(Size::Logical(LogicalSize::new(f64::from(width), f64::from(height))))
        .map_err(|erro| erro.to_string())?;
    let fisico = tamanho_fisico(&janela, tamanho)?;
    let estado_preferencias = app.state::<EstadoPreferencias>();
    let mut preferencias = estado_preferencias
        .0
        .lock()
        .map_err(|erro| erro.to_string())?;
    preferencias.tamanho = tamanho;
    let atual = janela.outer_position().map_err(|erro| erro.to_string())?;
    let posicao = if preferencias.posicao == PosicaoJanela::Personalizada {
        limitar_posicao(atual, area, fisico)
    } else {
        posicao_preset(preferencias.posicao, area, fisico)
    };
    janela
        .set_position(Position::Physical(posicao))
        .map_err(|erro| erro.to_string())?;
    preferencias.x = posicao.x;
    preferencias.y = posicao.y;
    gravar_preferencias(&app.state::<CaminhoPreferencias>().0, &preferencias)?;
    emitir_preferencias(app, &preferencias);
    Ok(())
}

fn definir_posicao(app: &AppHandle, preset: PosicaoJanela) -> Result<(), String> {
    sair_chat_para_preset(app)?;
    let janela = app
        .get_webview_window("principal")
        .ok_or_else(|| "janela principal indisponível".to_string())?;
    let area = area_util(&janela)?;
    let preferencias_estado = app.state::<EstadoPreferencias>();
    let mut preferencias = preferencias_estado
        .0
        .lock()
        .map_err(|erro| erro.to_string())?;
    let tamanho = tamanho_fisico(&janela, preferencias.tamanho)?;
    let posicao = posicao_preset(preset, area, tamanho);
    janela
        .set_position(Position::Physical(posicao))
        .map_err(|erro| erro.to_string())?;
    preferencias.posicao = preset;
    preferencias.x = posicao.x;
    preferencias.y = posicao.y;
    gravar_preferencias(&app.state::<CaminhoPreferencias>().0, &preferencias)?;
    emitir_preferencias(app, &preferencias);
    Ok(())
}

fn salvar_geometria_atual(app: &AppHandle) -> Result<(), String> {
    if chat_em_tela_cheia(app) { return Ok(()); }
    let janela = app
        .get_webview_window("principal")
        .ok_or_else(|| "janela principal indisponível".to_string())?;
    let area = area_util(&janela)?;
    let tamanho = janela.outer_size().map_err(|erro| erro.to_string())?;
    let atual = janela.outer_position().map_err(|erro| erro.to_string())?;
    let posicao = limitar_posicao(atual, area, tamanho);
    if posicao != atual {
        janela
            .set_position(Position::Physical(posicao))
            .map_err(|erro| erro.to_string())?;
    }
    let estado_preferencias = app.state::<EstadoPreferencias>();
    let mut preferencias = estado_preferencias
        .0
        .lock()
        .map_err(|erro| erro.to_string())?;
    let tamanho_preset = tamanho_fisico(&janela, preferencias.tamanho)?;
    if preferencias.posicao != PosicaoJanela::Personalizada
        && posicao != posicao_preset(preferencias.posicao, area, tamanho_preset)
    {
        preferencias.posicao = PosicaoJanela::Personalizada;
    }
    preferencias.x = posicao.x;
    preferencias.y = posicao.y;
    gravar_preferencias(&app.state::<CaminhoPreferencias>().0, &preferencias)?;
    emitir_preferencias(app, &preferencias);
    Ok(())
}

fn ocultar_janela(app: &AppHandle) -> Result<(), String> {
    // Em chat, persiste SOMENTE a captura compacta; conserva captura e fullscreen
    // na memória. Restaurar exibe o mesmo chat e fechar ainda recupera o olho.
    let preferencias = app.state::<EstadoPreferencias>().0.lock()
        .map_err(|erro| erro.to_string())?.clone();
    let compacta = app.state::<EstadoChat>().0.lock()
        .map_err(|erro| erro.to_string())?.preferencias_ao_ocultar(&preferencias);
    if let Some(compacta) = compacta {
        gravar_preferencias(&app.state::<CaminhoPreferencias>().0, &compacta)?;
    } else {
        salvar_geometria_atual(app)?;
    }
    let janela = app
        .get_webview_window("principal")
        .ok_or_else(|| "janela principal indisponível".to_string())?;
    // Antes de ocultar, força o modo passivo: se algo reexibir esta janela
    // sem passar por restaurar_interativo, ela já nasce clique-através.
    forcar_modo_passivo(app);
    janela.hide().map_err(|erro| erro.to_string())?;
    atualizar_visibilidade_onda(app, Some(false), None)
}

fn restaurar_interativo(app: &AppHandle) -> Result<(), String> {
    // Encerra qualquer silêncio de emergência: restauração é decisão do usuário.
    if let Some(silencio) = app.try_state::<Silencio>() {
        silencio.0.store(false, Ordering::SeqCst);
    }
    let janela = app
        .get_webview_window("principal")
        .ok_or_else(|| "janela principal indisponível".to_string())?;
    janela.show().map_err(|erro| erro.to_string())?;
    atualizar_visibilidade_onda(app, Some(true), None)?;
    janela
        .set_ignore_cursor_events(false)
        .map_err(|erro| erro.to_string())?;
    janela.set_focus().map_err(|erro| erro.to_string())?;
    app.state::<ModoPassivo>().0.store(false, Ordering::SeqCst);
    let _ = app.emit("jarvis:modo", false);
    Ok(())
}

fn solicitar_salvamento(app: &AppHandle) {
    if chat_em_tela_cheia(app) { return; }
    if let Some(salvar) = app.try_state::<SalvarGeometria>() {
        if let Ok(sender) = salvar.0.lock() {
            let _ = sender.send(());
        }
    }
}

// ------------------------------------------------------- restrições da ponte

/// Rotas GET permitidas.
const ROTAS_GET: &[&str] = &["/api/health"];

/// Rotas POST com corpo JSON permitidas.
const ROTAS_POST_JSON: &[&str] = &[
    "/api/mensagem",
    "/api/estado",
    "/api/interromper",
    "/api/nova-sessao",
    "/api/falar",
];

/// Só caminhos /api/ simples: sem query, sem ".." — a ponte não é proxy aberto.
fn caminho_simples(caminho: &str) -> bool {
    caminho.starts_with("/api/")
        && !caminho.contains("..")
        && !caminho.contains('?')
        && !caminho.contains('#')
        && !caminho.contains(' ')
}

fn validar_get(caminho: &str) -> Result<(), String> {
    if ROTAS_GET.contains(&caminho) {
        Ok(())
    } else {
        Err("rota GET não permitida pela ponte".to_string())
    }
}

fn validar_post_json(caminho: &str) -> Result<(), String> {
    if ROTAS_POST_JSON.contains(&caminho) {
        return Ok(());
    }
    if let Some(id) = caminho.strip_prefix("/api/permissao/") {
        if !id.is_empty()
            && id.len() <= 64
            && id
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
        {
            return Ok(());
        }
    }
    Err("rota POST não permitida pela ponte".to_string())
}

fn validar_post_bytes(caminho: &str, tipo: &str) -> Result<(), String> {
    if caminho != "/api/audio" {
        return Err("rota de bytes não permitida pela ponte".to_string());
    }
    let base = tipo.split(';').next().unwrap_or("").trim().to_lowercase();
    if base.starts_with("audio/") || base == "application/octet-stream" {
        Ok(())
    } else {
        Err("tipo de conteúdo não permitido pela ponte".to_string())
    }
}

// ---------------------------------------------------------------- ponte HTTP

fn http_request(
    porta: u16,
    metodo: &str,
    caminho: &str,
    corpo: Option<(&[u8], &str)>,
) -> Result<String, String> {
    let mut fluxo =
        TcpStream::connect((HOST, porta)).map_err(|e| format!("conexão falhou: {e}"))?;
    fluxo
        .set_read_timeout(Some(Duration::from_secs(300)))
        .map_err(|e| e.to_string())?;
    fluxo
        .set_write_timeout(Some(Duration::from_secs(30)))
        .map_err(|e| e.to_string())?;

    let cabecalho = match corpo {
        Some((conteudo, tipo)) => format!(
            "{metodo} {caminho} HTTP/1.1\r\nHost: {HOST}:{porta}\r\nAccept: application/json\r\nContent-Type: {tipo}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
            conteudo.len()
        ),
        None => format!(
            "{metodo} {caminho} HTTP/1.1\r\nHost: {HOST}:{porta}\r\nAccept: application/json\r\nConnection: close\r\n\r\n"
        ),
    };
    fluxo
        .write_all(cabecalho.as_bytes())
        .map_err(|e| format!("envio: {e}"))?;
    if let Some((conteudo, _)) = corpo {
        fluxo.write_all(conteudo).map_err(|e| format!("envio: {e}"))?;
    }
    fluxo.flush().map_err(|e| format!("envio: {e}"))?;

    let mut bruto = Vec::new();
    fluxo.read_to_end(&mut bruto)
        .map_err(|e| format!("leitura: {e}"))?;
    let texto = String::from_utf8_lossy(&bruto);
    let (cabecalhos, conteudo) = texto
        .split_once("\r\n\r\n")
        .ok_or_else(|| "resposta malformada".to_string())?;
    let status = cabecalhos.lines().next().unwrap_or("").trim().to_string();
    if status.contains("HTTP") && status.contains(" 2") {
        Ok(conteudo.to_string())
    } else {
        Err(status)
    }
}

/// Fluxo SSE do backend → eventos para a janela. Reconecta em queda.
fn sse_conexao(app: &AppHandle, porta: u16) -> Result<(), String> {
    let mut fluxo =
        TcpStream::connect((HOST, porta)).map_err(|e| format!("conexão: {e}"))?;
    fluxo
        .set_read_timeout(Some(Duration::from_secs(30)))
        .map_err(|e| e.to_string())?;
    let pedido = format!(
        "GET /api/eventos HTTP/1.1\r\nHost: {HOST}:{porta}\r\nAccept: text/event-stream\r\n\r\n"
    );
    fluxo.write_all(pedido.as_bytes())
        .map_err(|e| format!("envio: {e}"))?;
    fluxo.flush().map_err(|e| format!("envio: {e}"))?;

    let mut leitor = BufReader::new(fluxo);
    let mut linha = String::new();
    let mut dados = String::new();
    loop {
        linha.clear();
        let lidos = leitor
            .read_line(&mut linha)
            .map_err(|e| format!("fluxo: {e}"))?;
        if lidos == 0 {
            return Err("backend encerrou o fluxo".to_string());
        }
        let linha = linha.trim_end_matches(['\r', '\n']);
        if let Some(resto) = linha.strip_prefix("data: ") {
            if !dados.is_empty() {
                dados.push('\n');
            }
            dados.push_str(resto);
        } else if linha.is_empty() && !dados.is_empty() {
            if let Ok(evento) = serde_json::from_str::<Value>(&dados) {
                // o envelope SSE é {tipo, dados, ts}: a janela só precisa do
                // conteúdo de dados dos eventos de estado
                let eh_estado =
                    evento.get("tipo").and_then(|t| t.as_str()) == Some("estado");
                if eh_estado {
                    if let Some(conteudo) = evento.get("dados").cloned() {
                        let _ = app.emit("jarvis:estado", conteudo);
                    }
                }
            }
            dados.clear();
        }
        // linhas de comentário (keep-alive ": ...") são ignoradas
    }
}

fn sse_repeticao(app: AppHandle, porta: u16) {
    loop {
        if let Err(erro) = sse_conexao(&app, porta) {
            eprintln!("eventos: {erro} — reconectando em 3 s");
            std::thread::sleep(Duration::from_secs(3));
        }
    }
}

// ---------------------------------------------------------------- comandos

#[tauri::command]
fn get_api(porta: State<'_, BackendPorta>, caminho: String) -> Result<String, String> {
    if !caminho_simples(&caminho) {
        return Err("caminho inválido".to_string());
    }
    validar_get(&caminho)?;
    http_request(porta.0, "GET", &caminho, None)
}

#[tauri::command]
fn post_api(porta: State<'_, BackendPorta>, caminho: String, corpo: String) -> Result<String, String> {
    if !caminho_simples(&caminho) {
        return Err("caminho inválido".to_string());
    }
    validar_post_json(&caminho)?;
    http_request(
        porta.0,
        "POST",
        &caminho,
        Some((corpo.as_bytes(), "application/json; charset=utf-8")),
    )
}

#[tauri::command]
fn post_bytes(
    porta: State<'_, BackendPorta>,
    caminho: String,
    bytes: Vec<u8>,
    tipo: String,
) -> Result<String, String> {
    if !caminho_simples(&caminho) {
        return Err("caminho inválido".to_string());
    }
    validar_post_bytes(&caminho, &tipo)?;
    http_request(porta.0, "POST", &caminho, Some((bytes.as_slice(), &tipo)))
}

fn alternar_modo(app: &AppHandle) {
    if app
        .get_webview_window("principal")
        .is_some_and(|janela| janela.is_visible().ok() == Some(false))
    {
        let _ = restaurar_interativo(app);
        return;
    }
    let passivo = !app.state::<ModoPassivo>().0.load(Ordering::SeqCst);
    if let Some(janela) = app.get_webview_window("principal") {
        if janela.set_ignore_cursor_events(passivo).is_err() {
            return;
        }
    }
    app.state::<ModoPassivo>().0.store(passivo, Ordering::SeqCst);
    let _ = app.emit("jarvis:modo", passivo);
}

#[tauri::command]
fn definir_modo_passivo(app: AppHandle, passivo: bool) -> Result<(), String> {
    if let Some(janela) = app.get_webview_window("principal") {
        // Janela oculta NUNCA vira interativa: invisível e capturando entrada
        // é exatamente o estado que travou o desktop em 14/11.
        if !passivo
            && janela.is_visible().map_err(|erro| erro.to_string())? != true
        {
            return Err("janela oculta: use Restaurar / Interagir antes do modo interativo".to_string());
        }
        janela
            .set_ignore_cursor_events(passivo)
            .map_err(|e| e.to_string())?;
    }
    app.state::<ModoPassivo>().0.store(passivo, Ordering::SeqCst);
    let _ = app.emit("jarvis:modo", passivo);
    Ok(())
}

#[tauri::command]
fn alternar_modo_cmd(app: AppHandle) {
    alternar_modo(&app);
}

#[tauri::command]
fn modo_atual(modo: State<'_, ModoPassivo>) -> bool {
    modo.0.load(Ordering::SeqCst)
}

/// Prova de vida do WebView da janela principal (chamado pelo app.js a cada 3 s).
#[tauri::command]
fn batimento(batimento: State<'_, Batimento>) {
    batimento.0.store(agora_milis(), Ordering::SeqCst);
}

#[tauri::command]
fn atalho_atual(atalho: State<'_, EstadoAtalho>) -> bool {
    atalho.0.load(Ordering::SeqCst)
}

#[tauri::command]
fn preferencias_janela(preferencias: State<'_, EstadoPreferencias>) -> PreferenciasJanela {
    preferencias
        .0
        .lock()
        .map(|valor| valor.clone())
        .unwrap_or_default()
}

#[tauri::command]
fn definir_tamanho_janela(app: AppHandle, tamanho: TamanhoJanela) -> Result<(), String> {
    definir_tamanho(&app, tamanho)
}

#[tauri::command]
fn definir_posicao_janela(app: AppHandle, posicao: PosicaoJanela) -> Result<(), String> {
    definir_posicao(&app, posicao)
}

#[tauri::command]
fn ocultar_janela_cmd(app: AppHandle) -> Result<(), String> {
    ocultar_janela(&app)
}

#[tauri::command]
fn restaurar_janela_cmd(app: AppHandle) -> Result<(), String> {
    restaurar_interativo(&app)
}

#[tauri::command]
fn arrastar_janela(app: AppHandle) -> Result<(), String> {
    if chat_em_tela_cheia(&app) {
        return Err("volte ao olho antes de arrastar".to_string());
    }
    if app.state::<ModoPassivo>().0.load(Ordering::SeqCst) {
        return Err("ative o modo interativo antes de mover a janela".to_string());
    }
    app.get_webview_window("principal")
        .ok_or_else(|| "janela principal indisponível".to_string())?
        .start_dragging()
        .map_err(|erro| erro.to_string())
}

// ---------------------------------------------------------------- aplicação

fn main() {
    // Antes do Builder: janelas declaradas no Tauri já existem quando setup roda.
    let guarda = match reservar_instancia(PORTA_INSTANCIA) {
        Ok(listener) => GuardaInstancia { _listener: listener },
        Err(erro) => {
            eprintln!("Jarvis já está em execução ou a guarda 127.0.0.1:{PORTA_INSTANCIA} está ocupada: {erro}. Esta instância será encerrada.");
            std::process::exit(0);
        }
    };
    let porta = std::env::var("JARVIS_BACKEND_PORTA")
        .ok()
        .and_then(|p| p.trim().parse().ok())
        .unwrap_or(PORTA_PADRAO);

    tauri::Builder::default()
        .manage(guarda)
        .manage(EstadoAtalho(AtomicBool::new(false)))
        .manage(BackendPorta(porta))
        .manage(ModoPassivo(AtomicBool::new(true)))
        .manage(Silencio(AtomicBool::new(false)))
        .manage(Batimento(AtomicU64::new(0)))
        .manage(EstadoChat(std::sync::Mutex::new(GeometriaChat::default())))
        .manage(EstadoOnda(std::sync::Mutex::new(VisibilidadeOnda {
            desejada: true,
            tela_cheia: false,
        })))
        .setup(move |app| {
            let app_handle = app.handle().clone();
            let config_path = caminho_configuracao(&app_handle)?;
            let mut preferencias = carregar_preferencias(&config_path);
            app.manage(EstadoPreferencias(std::sync::Mutex::new(preferencias.clone())));
            app.manage(CaminhoPreferencias(config_path.clone()));

            // Modo inicial: passivo — o desktop atrás fica clicável.
            if let Some(janela) = app.get_webview_window("principal") {
                let _ = janela.set_ignore_cursor_events(true);
                aplicar_preferencias_inicio(&janela, &mut preferencias)?;
                gravar_preferencias(&config_path, &preferencias)?;
                let estado_preferencias = app.state::<EstadoPreferencias>();
                if let Ok(mut estado) = estado_preferencias.0.lock() {
                    *estado = preferencias.clone();
                }

                let eventos_app = app_handle.clone();
                let eventos_janela = janela.clone();
                janela.on_window_event(move |evento| match evento {
                    tauri::WindowEvent::CloseRequested { api, .. } => {
                        // Fechar o olho (Alt+F4, "Finalizar tarefa", etc.) OCULTA
                        // o Jarvis; não encerra. Saída real: bandeja > Sair ou
                        // Ctrl+Alt+Shift+J duas vezes. Janela oculta nunca
                        // intercepta entrada e o app nunca vira um fantasma
                        // sem janelas nem sai sem o usuário perceber.
                        api.prevent_close();
                        let _ = ocultar_janela(&eventos_app);
                    }
                    tauri::WindowEvent::Moved(posicao) => {
                        // O fullscreen cobre o monitor, não a área útil. Não o limitar.
                        if chat_em_tela_cheia(&eventos_app) { return; }
                        if let (Ok(area), Ok(tamanho)) =
                            (area_util(&eventos_janela), eventos_janela.outer_size())
                        {
                            let limitada = limitar_posicao(*posicao, area, tamanho);
                            if limitada != *posicao {
                                let _ = eventos_janela
                                    .set_position(Position::Physical(limitada));
                            }
                        }
                        solicitar_salvamento(&eventos_app);
                    }
                    tauri::WindowEvent::Resized(_) => solicitar_salvamento(&eventos_app),
                    _ => {}
                });
            }

            configurar_onda(&app_handle)?;

            // A onda também não encerra o app ao ser fechada: apenas se oculta.
            if let Some(onda) = app.get_webview_window("onda") {
                let onda_evt = onda.clone();
                onda.on_window_event(move |evento| {
                    if let tauri::WindowEvent::CloseRequested { api, .. } = evento {
                        api.prevent_close();
                        let _ = onda_evt.hide();
                    }
                });
            }

            // Debounce das notificações de movimento/redimensionamento.
            let (sender, receiver) = std::sync::mpsc::channel();
            app.manage(SalvarGeometria(std::sync::Mutex::new(sender)));
            let worker_app = app_handle.clone();
            std::thread::spawn(move || loop {
                if receiver.recv().is_err() {
                    break;
                }
                std::thread::sleep(Duration::from_millis(350));
                while receiver.try_recv().is_ok() {}
                // Serializa com comandos/presets: um debounce antigo não pode gravar
                // entre a captura compacta e o redimensionamento de chat.
                let salvar_app = worker_app.clone();
                let _ = worker_app.run_on_main_thread(move || {
                    let _ = salvar_geometria_atual(&salvar_app);
                });
            });

            // Bandeja: interação, visibilidade, tamanho, posição e saída.
            let item_alternar = tauri::menu::MenuItem::with_id(
                app, "alternar", "Alternar modo (Ctrl+Alt+J)", true, None::<&str>,
            )?;
            let item_ocultar =
                tauri::menu::MenuItem::with_id(app, "ocultar", "Ocultar Jarvis", true, None::<&str>)?;
            let item_onda = tauri::menu::MenuItem::with_id(
                app, "onda_ocultar", "Onda: Ocultar/Exibir", true, None::<&str>,
            )?;
            let item_restaurar = tauri::menu::MenuItem::with_id(
                app, "restaurar", "Restaurar / Interagir", true, None::<&str>,
            )?;
            let item_compacto = tauri::menu::MenuItem::with_id(
                app, "tamanho_compacto", "Tamanho: Compacto (300 × 300)", true, None::<&str>,
            )?;
            let item_normal = tauri::menu::MenuItem::with_id(
                app, "tamanho_normal", "Tamanho: Normal (520 × 520)", true, None::<&str>,
            )?;
            let item_grande = tauri::menu::MenuItem::with_id(
                app, "tamanho_grande", "Tamanho: Grande (800 × 800)", true, None::<&str>,
            )?;
            let item_centro =
                tauri::menu::MenuItem::with_id(app, "pos_centro", "Posição: Centro", true, None::<&str>)?;
            let item_inf_esq = tauri::menu::MenuItem::with_id(
                app, "pos_inf_esq", "Posição: Inferior esquerdo", true, None::<&str>,
            )?;
            let item_inf_dir = tauri::menu::MenuItem::with_id(
                app, "pos_inf_dir", "Posição: Inferior direito", true, None::<&str>,
            )?;
            let item_lateral_esq = tauri::menu::MenuItem::with_id(
                app, "pos_lateral_esq", "Posição: Lateral esquerda", true, None::<&str>,
            )?;
            let item_lateral_dir = tauri::menu::MenuItem::with_id(
                app, "pos_lateral_dir", "Posição: Lateral direita", true, None::<&str>,
            )?;
            let item_sair =
                tauri::menu::MenuItem::with_id(app, "sair", "Sair", true, None::<&str>)?;
            let item_emergencia = tauri::menu::MenuItem::with_id(
                app,
                "emergencia",
                "Emergência: Ocultar tudo (Ctrl+Alt+Shift+J)",
                true,
                None::<&str>,
            )?;
            let menu = tauri::menu::Menu::with_items(
                app,
                &[
                    &item_alternar,
                    &item_restaurar,
                    &item_ocultar,
                    &item_onda,
                    &item_compacto,
                    &item_normal,
                    &item_grande,
                    &item_centro,
                    &item_inf_esq,
                    &item_inf_dir,
                    &item_lateral_esq,
                    &item_lateral_dir,
                    &item_emergencia,
                    &item_sair,
                ],
            )?;
            tauri::tray::TrayIconBuilder::with_id("bandeja")
                .icon(app.default_window_icon().expect("ícone do app").clone())
                .tooltip("Jarvis")
                .menu(&menu)
                .show_menu_on_left_click(true)
                .on_menu_event(|app, evento| match evento.id().as_ref() {
                    "alternar" => alternar_modo(app),
                    "ocultar" => { let _ = ocultar_janela(app); }
                    "onda_ocultar" => { let _ = alternar_onda(app); }
                    "restaurar" => { let _ = restaurar_interativo(app); }
                    "tamanho_compacto" => { let _ = definir_tamanho(app, TamanhoJanela::Compacto); }
                    "tamanho_normal" => { let _ = definir_tamanho(app, TamanhoJanela::Normal); }
                    "tamanho_grande" => { let _ = definir_tamanho(app, TamanhoJanela::Grande); }
                    "pos_centro" => { let _ = definir_posicao(app, PosicaoJanela::Centro); }
                    "pos_inf_esq" => { let _ = definir_posicao(app, PosicaoJanela::InferiorEsquerdo); }
                    "pos_inf_dir" => { let _ = definir_posicao(app, PosicaoJanela::InferiorDireito); }
                    "pos_lateral_esq" => { let _ = definir_posicao(app, PosicaoJanela::LateralEsquerda); }
                    "pos_lateral_dir" => { let _ = definir_posicao(app, PosicaoJanela::LateralDireita); }
                    "emergencia" => emergencia_acao(app),
                    "sair" => {
                        let _ = salvar_geometria_atual(app);
                        // Rede de segurança: se o event loop não processar a
                        // saída em 2 s (travado), encerra o processo por conta
                        // própria. Saída normal acontece antes disso.
                        std::thread::spawn(|| {
                            std::thread::sleep(Duration::from_secs(2));
                            eprintln!("saída: event loop não confirmou em 2 s; encerrando forçado");
                            std::process::exit(0);
                        });
                        if let Some(janela) = app.get_webview_window("principal") {
                            let _ = janela.destroy();
                        }
                        if let Some(onda) = app.get_webview_window("onda") {
                            let _ = onda.destroy();
                        }
                        app.exit(0);
                    }
                    _ => {}
                })
                .build(app)?;

            // Atalho global: Ctrl+Alt+J alterna passivo/interativo.
            let atalho = tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, _atalho, evento| {
                    if evento.state() == tauri_plugin_global_shortcut::ShortcutState::Pressed {
                        alternar_modo(app);
                    }
                })
                .build();
            match app.handle().plugin(atalho) {
                Ok(()) => {
                    let atalho_app = app_handle.clone();
                    std::thread::spawn(move || {
                        // A API do plugin despacha o registro à thread principal.
                        registrar_com_retentativas(|| {
                            let resultado = atalho_app.global_shortcut().register("ctrl+alt+j")
                                .map_err(|erro| erro.to_string());
                            let registrado = resultado.is_ok();
                            atalho_app.state::<EstadoAtalho>().0.store(registrado, Ordering::SeqCst);
                            let _ = atalho_app.emit("jarvis:atalho", registrado);
                            resultado
                        }, || std::thread::sleep(Duration::from_secs(5)));
                    });
                }
                Err(erro) => {
                    eprintln!("atalho: plugin indisponível: {erro}; use Alternar modo na bandeja");
                    let _ = app.emit("jarvis:atalho", false);
                }
            }

            // Fluxo de eventos do backend → janela.
            let sse_app = app_handle.clone();
            std::thread::spawn(move || sse_repeticao(sse_app, porta));

            // Atalho de emergência nativo (Ctrl+Alt+Shift+J): thread própria com
            // fila Win32, independente do event loop, do WebView e do backend.
            #[cfg(windows)]
            iniciar_atalho_emergencia(app_handle.clone());

            // Vigia da interface: recupera o desktop se o WebView congelar.
            iniciar_vigia_interface(app_handle.clone());

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_api,
            post_api,
            post_bytes,
            definir_chat_tela_cheia,
            definir_modo_passivo,
            alternar_modo_cmd,
            modo_atual,
            atalho_atual,
            batimento,
            preferencias_janela,
            definir_tamanho_janela,
            definir_posicao_janela,
            ocultar_janela_cmd,
            restaurar_janela_cmd,
            arrastar_janela
        ])
        .run(tauri::generate_context!())
        .expect("erro ao iniciar o Jarvis desktop");
}

#[cfg(test)]
mod onda_tests {
    #[test]
    fn guarda_reserva_porta_ate_soltar_listener() {
        let guarda = super::reservar_instancia(0).unwrap();
        let porta = guarda.local_addr().unwrap().port();
        assert!(super::reservar_instancia(porta).is_err());
        drop(guarda);
        assert!(super::reservar_instancia(porta).is_ok());
    }

    #[test]
    fn atalho_ocupado_esgota_seis_retentativas_sem_erro_fatal() {
        let mut tentativas = 0;
        let mut esperas = 0;
        assert!(!super::registrar_com_retentativas(|| {
            tentativas += 1;
            Err("ocupado".to_string())
        }, || esperas += 1));
        assert_eq!(tentativas, 7);
        assert_eq!(esperas, 6);
    }

    #[test]
    fn atalho_liberado_interrompe_retentativas() {
        let mut tentativas = 0;
        let mut esperas = 0;
        assert!(super::registrar_com_retentativas(|| {
            tentativas += 1;
            if tentativas < 3 { Err("ocupado".to_string()) } else { Ok(()) }
        }, || esperas += 1));
        assert_eq!(tentativas, 3);
        assert_eq!(esperas, 2);
    }

    #[test]
    fn ocultar_chat_persiste_compacta_sem_consumir_captura_para_restaurar() {
        let compacta = tauri::PhysicalRect {
            position: tauri::PhysicalPosition::new(-1250, 125),
            size: tauri::PhysicalSize::new(650, 650),
        };
        let monitor = tauri::PhysicalRect {
            position: tauri::PhysicalPosition::new(-1920, 0),
            size: tauri::PhysicalSize::new(1920, 1080),
        };
        let preferencias = super::PreferenciasJanela::default();
        let mut estado = super::GeometriaChat::default();
        assert!(estado.preferencias_ao_ocultar(&preferencias).is_none());
        estado.capturar(compacta);
        for _ in 0..2 {
            let salvas = estado.preferencias_ao_ocultar(&preferencias).unwrap();
            assert_eq!((salvas.x, salvas.y), (-1250, 125));
            assert_eq!(salvas.tamanho, super::TamanhoJanela::Normal);
            assert!(!estado.permite_salvar());
            estado.capturar(monitor); // Reexibir/abrir de novo não perde a compacta.
        }
        let restaurada = estado.anterior.take().unwrap();
        assert_eq!(restaurada.position, compacta.position);
        assert_eq!(restaurada.size, compacta.size);
        assert!(estado.permite_salvar());
    }

    #[test]
    fn chat_captura_uma_vez_e_bloqueia_persistencia_ate_restaurar() {
        let compacta = tauri::PhysicalRect {
            position: tauri::PhysicalPosition::new(-1250, 125),
            size: tauri::PhysicalSize::new(650, 650), // 520 lógicos a 125%
        };
        let monitor = tauri::PhysicalRect {
            position: tauri::PhysicalPosition::new(-1920, 0),
            size: tauri::PhysicalSize::new(1920, 1080),
        };
        let mut estado = super::GeometriaChat::default();
        assert!(estado.permite_salvar());
        estado.capturar(compacta);
        assert!(!estado.permite_salvar());
        estado.capturar(monitor);
        let restaurada = estado.anterior.take().unwrap();
        assert_eq!(restaurada.position, compacta.position);
        assert_eq!(restaurada.size, compacta.size);
        assert!(estado.permite_salvar());
    }

    #[test]
    fn tela_cheia_so_oculta_onda_para_janelas_de_terceiros() {
        let monitor = (-1920, -40, 0, 1040);
        let nossos = [10, 20];
        assert!(super::tela_cheia_de_terceiro(&nossos, 30, monitor, monitor));
        for hwnd in nossos {
            assert!(!super::tela_cheia_de_terceiro(&nossos, hwnd, monitor, monitor));
        }
        for retangulo in [
            (-1920, -40, 0, 1000), // área útil não é o monitor inteiro
            (-1919, -40, 0, 1040),
            (-1920, -39, 0, 1040),
            (-1920, -40, -1, 1040),
            (0, 0, 1920, 1080), // outro monitor
        ] {
            assert!(!super::tela_cheia_de_terceiro(&nossos, 30, monitor, retangulo));
        }
        assert!(!super::tela_cheia_de_terceiro(&nossos, 0, monitor, monitor));
    }
}

#[cfg(test)]
mod emergencia_tests {
    use super::{agora_milis, Batimento, Silencio};
    use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};

    #[test]
    fn agora_milis_avanca_e_eh_nao_zero() {
        let antes = agora_milis();
        assert!(antes > 0);
        std::thread::sleep(std::time::Duration::from_millis(5));
        let depois = agora_milis();
        assert!(depois >= antes);
    }

    #[test]
    fn silencio_e_batimento_sao_independentes_e_alternaveis() {
        // Estados compartilhados entre threads (emergência/vigia/bandeja)
        // precisam ser atomics simples, sem mutex que uma thread travada
        // poderia segurar para sempre.
        let silencio = Silencio(AtomicBool::new(false));
        let batimento = Batimento(AtomicU64::new(0));
        assert!(!silencio.0.load(Ordering::SeqCst));
        silencio.0.store(true, Ordering::SeqCst);
        assert!(silencio.0.load(Ordering::SeqCst));
        batimento.0.store(agora_milis(), Ordering::SeqCst);
        assert!(batimento.0.load(Ordering::SeqCst) > 0);
    }
}

#[cfg(all(test, windows))]
mod win32_tests {
    use super::win32;
    use std::ffi::c_void;

    const WS_VISIBLE: u32 = 0x1000_0000;
    const PM_REMOVE: u32 = 1;

    type ProcJanela = unsafe extern "system" fn(*mut c_void, u32, usize, isize) -> isize;

    #[repr(C)]
    struct WndClassExW {
        cb_size: u32,
        estilo: u32,
        proc_janela: ProcJanela,
        cls_extra: i32,
        wnd_extra: i32,
        instancia: *mut c_void,
        icone: *mut c_void,
        cursor: *mut c_void,
        fundo: *mut c_void,
        menu: *const u16,
        nome_classe: *const u16,
        icone_pequeno: *mut c_void,
    }

    #[link(name = "user32")]
    extern "system" {
        fn RegisterClassExW(classe: *const WndClassExW) -> u16;
        fn CreateWindowExW(
            estilo_ex: u32,
            classe: *const u16,
            titulo: *const u16,
            estilo: u32,
            x: i32,
            y: i32,
            largura: i32,
            altura: i32,
            pai: *mut c_void,
            menu: *mut c_void,
            instancia: *mut c_void,
            param: *mut c_void,
        ) -> *mut c_void;
        fn DestroyWindow(hwnd: *mut c_void) -> i32;
        fn PeekMessageW(msg: *mut win32::Msg, hwnd: *mut c_void, minimo: u32, maximo: u32, remover: u32) -> i32;
        fn DispatchMessageW(msg: *const win32::Msg) -> isize;
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn GetModuleHandleW(nome: *const u16) -> *mut c_void;
    }

    unsafe extern "system" fn proc_padrao(hwnd: *mut c_void, msg: u32, wparam: usize, lparam: isize) -> isize {
        DefWindowProcW(hwnd, msg, wparam, lparam)
    }
    #[link(name = "user32")]
    extern "system" {
        fn DefWindowProcW(hwnd: *mut c_void, msg: u32, wparam: usize, lparam: isize) -> isize;
    }

    fn wide(texto: &str) -> Vec<u16> {
        texto.encode_utf16().collect()
    }

    fn bombear_ate_processar(milis: u64) {
        let limite = std::time::Instant::now() + std::time::Duration::from_millis(milis);
        while std::time::Instant::now() < limite {
            let mut msg = win32::Msg::default();
            unsafe {
                while PeekMessageW(&mut msg, std::ptr::null_mut(), 0, 0, PM_REMOVE) != 0 {
                    DispatchMessageW(&msg);
                }
            }
            std::thread::sleep(std::time::Duration::from_millis(25));
        }
    }

    #[test]
    fn enumeracao_e_ocultacao_assincrona_encontram_janela_real() {
        unsafe {
            let instancia = GetModuleHandleW(std::ptr::null());
            let classe = wide("JarvisTesteEmergencia\0");
            let titulo = wide("JanelaTesteEmergencia\0");
            let wc = WndClassExW {
                cb_size: std::mem::size_of::<WndClassExW>() as u32,
                estilo: 0,
                proc_janela: proc_padrao,
                cls_extra: 0,
                wnd_extra: 0,
                instancia,
                icone: std::ptr::null_mut(),
                cursor: std::ptr::null_mut(),
                fundo: std::ptr::null_mut(),
                menu: std::ptr::null(),
                nome_classe: classe.as_ptr(),
                icone_pequeno: std::ptr::null_mut(),
            };
            assert_ne!(RegisterClassExW(&wc), 0, "classe de teste não registrada");
            let hwnd = CreateWindowExW(
                0,
                classe.as_ptr(),
                titulo.as_ptr(),
                WS_VISIBLE,
                0,
                0,
                120,
                80,
                std::ptr::null_mut(),
                std::ptr::null_mut(),
                instancia,
                std::ptr::null_mut(),
            );
            assert!(!hwnd.is_null(), "janela de teste não criada");
            bombear_ate_processar(300);
            assert_ne!(win32::IsWindowVisible(hwnd), 0, "janela de teste deveria estar visível");

            // Enumeração: a janela do processo aparece, e todas as devolvidas
            // pertencem a este processo.
            let hwnds = win32::janelas_do_processo();
            assert!(hwnds.contains(&hwnd), "enumeração não encontrou a janela de teste");

            // Ocultação assíncrona (mesma via da emergência).
            win32::ShowWindowAsync(hwnd, win32::SW_HIDE);
            bombear_ate_processar(600);
            assert_eq!(win32::IsWindowVisible(hwnd), 0, "janela deveria estar oculta");

            DestroyWindow(hwnd);
        }
    }
}

#[cfg(test)]
mod window_geometry_tests {
    use super::{
        dimensoes_logicas, limitar_posicao, parse_preferencias, posicao_preset,
        PosicaoJanela, PreferenciasJanela, TamanhoJanela,
    };
    use tauri::{PhysicalPosition, PhysicalRect, PhysicalSize};

    fn area(x: i32, y: i32, width: u32, height: u32) -> PhysicalRect<i32, u32> {
        PhysicalRect {
            position: PhysicalPosition::new(x, y),
            size: PhysicalSize::new(width, height),
        }
    }

    #[test]
    fn tamanhos_presets_sao_exatos() {
        assert_eq!(dimensoes_logicas(TamanhoJanela::Compacto), (300, 300));
        assert_eq!(dimensoes_logicas(TamanhoJanela::Normal), (520, 520));
        assert_eq!(dimensoes_logicas(TamanhoJanela::Grande), (800, 800));
    }

    #[test]
    fn presets_posicionam_centro_cantos_inferiores_e_laterais() {
        let monitor = area(100, 50, 1200, 800);
        let janela = PhysicalSize::new(300, 300);

        assert_eq!(
            posicao_preset(PosicaoJanela::Centro, monitor, janela),
            PhysicalPosition::new(550, 300)
        );
        assert_eq!(
            posicao_preset(PosicaoJanela::InferiorEsquerdo, monitor, janela),
            PhysicalPosition::new(100, 550)
        );
        assert_eq!(
            posicao_preset(PosicaoJanela::InferiorDireito, monitor, janela),
            PhysicalPosition::new(1000, 550)
        );
        assert_eq!(
            posicao_preset(PosicaoJanela::LateralEsquerda, monitor, janela),
            PhysicalPosition::new(100, 300)
        );
        assert_eq!(
            posicao_preset(PosicaoJanela::LateralDireita, monitor, janela),
            PhysicalPosition::new(1000, 300)
        );
    }

    #[test]
    fn clamp_respeita_origem_negativa_e_limites_da_area_util() {
        let monitor = area(-1920, -40, 1920, 1040);
        let janela = PhysicalSize::new(300, 300);

        assert_eq!(
            limitar_posicao(PhysicalPosition::new(-5000, 5000), monitor, janela),
            PhysicalPosition::new(-1920, 700)
        );
    }

    #[test]
    fn janela_maior_que_monitor_fica_alinhada_no_inicio_visivel() {
        let monitor = area(40, 30, 700, 600);
        let janela = PhysicalSize::new(800, 800);

        assert_eq!(
            limitar_posicao(PhysicalPosition::new(900, 900), monitor, janela),
            PhysicalPosition::new(40, 30)
        );
    }

    #[test]
    fn configuracao_ausente_ou_corrompida_usa_padrao_seguro() {
        assert_eq!(parse_preferencias(None), PreferenciasJanela::default());
        assert_eq!(
            parse_preferencias(Some("{ JSON invalido")),
            PreferenciasJanela::default()
        );
    }

    #[test]
    fn preferencias_sao_persistiveis_em_json() {
        let original = PreferenciasJanela {
            tamanho: TamanhoJanela::Grande,
            posicao: PosicaoJanela::InferiorDireito,
            x: 900,
            y: 500,
        };
        let json = serde_json::to_string(&original).unwrap();

        assert_eq!(parse_preferencias(Some(&json)), original);
    }
}
