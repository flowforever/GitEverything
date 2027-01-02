//! HELD pure Rust control-plane contracts for #464. No production integration.
//! Upper native adapter must prove checkout/forge identity, renderer incarnation,
//! durable journal receipts, resource ownership, and native destruction events.
//! No method here executes Git, closes a PTY, sends an AI turn, or kills a process.

use std::collections::{BTreeMap, HashMap};
use std::sync::mpsc::{self, Receiver, SyncSender, TryRecvError, TrySendError};

pub const MAX_DOCUMENTS: usize = 128;
pub const MAX_DRAFT_BYTES: usize = 64 * 1024;
pub const MAX_DRAFT_FIELDS: usize = 128;
pub const MAX_RESOURCES: usize = 128;
pub const MAX_NATIVE_CONTROL_QUEUE: usize = 16;
const PROBE_INTERVAL_MS: u64 = 100;
const PROBE_TIMEOUT_MS: u64 = 200;
const MISSES_TO_SUSPECT: u8 = 3;

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Denied {
    InvalidIdentity,
    WrongRevision,
    DuplicateDocument,
    UnknownDocument,
    StaleOwner,
    NotReady,
    Capacity,
    Sequence,
    PendingIntent,
    BadReceipt,
    DuplicateResource,
    UnknownResource,
    RendererBoundResource,
    NeedsCheckpoint,
    UnverifiedEditorProtocol,
    NativeOwnerStillRunning,
    NoFailure,
    TransitionInProgress,
    StaleTransition,
}

pub type Result<T> = std::result::Result<T, Denied>;

#[derive(Clone, Copy, Debug, Eq, PartialEq, Hash)]
pub enum Provider {
    GitHub,
    GitLab,
    Bitbucket,
}

#[derive(Clone, Eq, PartialEq, Hash)]
pub enum DocumentKey {
    Review {
        provider: Provider,
        canonical_authority: String,
        canonical_project: String,
        number: u64,
        canonical_checkout: String,
    },
    Repository {
        canonical_checkout: String,
    },
}

impl DocumentKey {
    /// Syntax validation is not checkout or remote proof. Native caller must
    /// resolve and verify these coordinates before constructing this key.
    pub fn verified_review(
        provider: Provider,
        authority: String,
        project: String,
        number: u64,
        checkout: String,
    ) -> Result<Self> {
        if !bounded(&authority, 255)
            || authority.chars().any(char::is_whitespace)
            || !bounded(&project, 4096)
            || number == 0
            || !valid_checkout(&checkout)
        {
            return Err(Denied::InvalidIdentity);
        }
        Ok(Self::Review {
            provider,
            canonical_authority: authority,
            canonical_project: project,
            number,
            canonical_checkout: checkout,
        })
    }

    pub fn verified_repository(checkout: String) -> Result<Self> {
        if !valid_checkout(&checkout) {
            return Err(Denied::InvalidIdentity);
        }
        Ok(Self::Repository { canonical_checkout: checkout })
    }
}

fn bounded(value: &str, max: usize) -> bool {
    !value.is_empty() && value.len() <= max && !value.chars().any(char::is_control)
}

fn valid_checkout(value: &str) -> bool {
    let b = value.as_bytes();
    let slash = |x: u8| x == b'/' || x == b'\\';
    let drive = b.len() >= 3 && b[0].is_ascii_alphabetic() && b[1] == b':' && slash(b[2]);
    let unc = b.len() >= 2 && slash(b[0]) && slash(b[1]);
    bounded(value, 32_768) && (value.starts_with('/') || drive || unc)
}

fn full_oid(value: &str) -> bool {
    matches!(value.len(), 40 | 64)
        && value.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

#[derive(Clone, Copy, Debug, Eq, PartialEq, Hash)]
pub enum Lens {
    Origin,
    Upstream,
}

#[derive(Clone, Debug, Eq, PartialEq)]
pub enum Revision {
    Review { base: String, head: String, lens: Lens },
    Repository { head: String, index_generation: u64, worktree_generation: u64 },
}

impl Revision {
    fn valid_for(&self, key: &DocumentKey) -> bool {
        match (self, key) {
            (Self::Review { base, head, .. }, DocumentKey::Review { .. }) => {
                full_oid(base) && full_oid(head) && base.len() == head.len()
            }
            (Self::Repository { head, .. }, DocumentKey::Repository { .. }) => full_oid(head),
            _ => false,
        }
    }
}

#[derive(Clone, Copy, Debug, Eq, Ord, PartialEq, PartialOrd, Hash)]
pub struct DocumentId(pub u64);

#[derive(Clone, Copy, Debug, Eq, Ord, PartialEq, PartialOrd, Hash)]
pub struct ResourceId(pub u64);

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum EditorProtocol {
    /// Current renderer-owned draft/input semantics: no destructive failure recovery.
    LegacyUnverified,
    /// Native adapter has established write-ahead intent/receipt behavior: all
    /// committed visible edits are accepted by host before renderer applies them.
    HostAcknowledged,
}

#[derive(Clone, Eq, PartialEq)]
pub struct NativeSource {
    // Native adapter derives these from Webview/connection identity; payload
    // labels from a renderer are not a source proof.
    label: String,
    incarnation: u64,
}

impl NativeSource {
    pub fn label(&self) -> &str { &self.label }
    pub fn incarnation(&self) -> u64 { self.incarnation }

    pub fn assigned(label: String, incarnation: u64) -> Result<Self> {
        if !bounded(&label, 255) || incarnation == 0 {
            return Err(Denied::InvalidIdentity);
        }
        Ok(Self { label, incarnation })
    }
}

#[derive(Clone, Eq, PartialEq)]
pub struct Lease {
    pub document: DocumentId,
    pub generation: u64,
    source: NativeSource,
    nonce: [u8; 16],
    revision: Revision,
}

impl Lease {
    pub fn source(&self) -> &NativeSource { &self.source }
    pub fn revision(&self) -> &Revision { &self.revision }
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Health {
    Starting,
    Ready,
    Suspect,
    Lost,
    Sealed,
    Transition,
    Parked,
}

// No Debug on any text, field identifiers or opaque receipt-bearing payload.
// Native logging may include only metadata, never draft bodies, credentials,
// thread/session identifiers or lease nonce.
#[derive(Clone, Eq, Ord, PartialEq, PartialOrd)]
pub enum DraftSlot {
    Comment,
    Description,
    Thread(String),
    ChatComposer(String),
}

impl DraftSlot {
    fn valid(&self) -> bool {
        match self {
            Self::Thread(id) | Self::ChatComposer(id) => bounded(id, 512),
            _ => true,
        }
    }
}

#[derive(Clone)]
pub struct DraftSnapshot {
    pub version: u64,
    entries: BTreeMap<DraftSlot, String>,
}

impl DraftSnapshot {
    pub fn field(&self, slot: &DraftSlot) -> Option<&str> {
        self.entries.get(slot).map(String::as_str)
    }
    pub fn text(&self) -> &str { self.field(&DraftSlot::Comment).unwrap_or("") }
    pub fn fields(&self) -> impl Iterator<Item = (&DraftSlot, &str)> {
        self.entries.iter().map(|(key, value)| (key, value.as_str()))
    }
}

#[derive(Clone)]
pub struct PersistIntent {
    pub document: DocumentId,
    pub revision: Revision,
    pub version: u64,
    pub slot: DraftSlot,
    author_generation: u64,
    record_id: [u8; 16],
    text: String,
}

impl PersistIntent {
    pub fn text(&self) -> &str { &self.text }
    pub fn record_id(&self) -> [u8; 16] { self.record_id }
    pub fn author_generation(&self) -> u64 { self.author_generation }
}

/// Only a trusted persistence worker may construct and submit this receipt,
/// after atomically committing the exact intent bytes to the native journal.
#[derive(Clone, Eq, PartialEq)]
pub struct DurableReceipt {
    pub document: DocumentId,
    pub revision: Revision,
    pub version: u64,
    pub slot: DraftSlot,
    pub author_generation: u64,
    pub record_id: [u8; 16],
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum ResourceKind {
    StagedImage,
    AiSession,
    Pty,
    NativeMutation,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Binding {
    RendererBound { generation: u64 },
    HostOwned,
    Settled,
}

/// Native authority controller creates this after the resource is registered
/// in its host-owned journal; a renderer-supplied boolean is not proof.
#[derive(Clone, Copy, Eq, PartialEq)]
pub enum RegistrationOwnership {
    RendererBound,
    NativeJournalled { receipt: [u8; 16] },
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum NativeOutcome {
    Completed,
    Failed,
    Cancelled,
}

struct Resource {
    kind: ResourceKind,
    binding: Binding,
    // Receipt IDs are opaque native records; commands cannot replay them.
    transfer_receipt: Option<[u8; 16]>,
    settle_receipt: Option<[u8; 16]>,
    outcome: Option<NativeOutcome>,
}

#[derive(Clone, Eq, PartialEq)]
pub struct TransferReceipt {
    pub document: DocumentId,
    pub resource: ResourceId,
    pub kind: ResourceKind,
    pub from_generation: u64,
    pub receipt: [u8; 16],
}

#[derive(Clone, Eq, PartialEq)]
pub struct SettleReceipt {
    pub document: DocumentId,
    pub resource: ResourceId,
    pub kind: ResourceKind,
    pub receipt: [u8; 16],
    pub outcome: NativeOutcome,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct ResourceStatus {
    pub id: ResourceId,
    pub kind: ResourceKind,
    pub binding: Binding,
    pub outcome: Option<NativeOutcome>,
}

fn nonzero_id(value: &[u8; 16]) -> bool {
    value.iter().any(|b| *b != 0)
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum TransitionKind {
    Replace,
    Close,
}

#[derive(Clone, Eq, PartialEq)]
pub struct TransitionTicket {
    pub document: DocumentId,
    pub generation: u64,
    pub kind: TransitionKind,
    serial: u64,
    old_source: NativeSource,
    previous: Health,
}

impl TransitionTicket {
    pub fn old_source(&self) -> &NativeSource { &self.old_source }
    pub fn requires_native_destroy(&self) -> bool { self.previous != Health::Lost }
}

/// Single-use native authority to send one destroy request for a reserved,
/// still-current transition. Not Clone and never returned via renderer IPC.
pub struct NativeDestroyPermit {
    ticket: TransitionTicket,
}

impl NativeDestroyPermit {
    pub fn document(&self) -> DocumentId { self.ticket.document }
    pub fn generation(&self) -> u64 { self.ticket.generation }
    pub fn source(&self) -> &NativeSource { &self.ticket.old_source }
}

#[derive(Clone)]
pub struct NativeDestroyed {
    pub document: DocumentId,
    pub generation: u64,
    pub source: NativeSource,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum RecoveryOffer {
    NoFailure,
    ReadOnlyPreview(Denied),
    ReplaceAvailable,
}

#[derive(Clone)]
pub struct Preview {
    pub document: DocumentId,
    pub revision: Revision,
    pub snapshot: DraftSnapshot,
    pub journal_has_pending: bool,
    // Deliberately no Lease. The preview is not a mutation or resource owner.
}

#[derive(Clone)]
pub struct Probe {
    pub lease: Lease,
    pub sequence: u64,
}

struct Document {
    key: DocumentKey,
    lease: Lease,
    health: Health,
    protocol: EditorProtocol,
    committed: DraftSnapshot,
    pending: Option<PersistIntent>,
    // Seal proves the managed editor has stopped accepting edits; not merely
    // an Activity hide. A renderer-owned protocol never qualifies.
    sealed_version: Option<u64>,
    resources: BTreeMap<ResourceId, Resource>,
    transition: Option<TransitionTicket>,
    transition_destroyed: bool,
    transition_dispatched: bool,
    outstanding: Option<(u64, u64)>,
    next_sequence: u64,
    next_due_ms: u64,
    missed: u8,
}

impl Document {
    fn reset_probes(&mut self) {
        self.outstanding = None;
        self.next_due_ms = 0;
        self.missed = 0;
    }

    fn has_renderer_bound(&self) -> bool {
        self.resources.values().any(|r| matches!(r.binding, Binding::RendererBound { .. }))
    }

    fn has_unsettled(&self) -> bool {
        self.resources.values().any(|r| r.binding != Binding::Settled)
    }
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct ShellTab {
    pub id: DocumentId,
    pub health: Health,
    pub pending_draft: bool,
    pub renderer_bound_resources: bool,
    pub unsettled_resources: bool,
}

#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ShellSnapshot {
    pub selected: Option<DocumentId>,
    pub tabs: Vec<ShellTab>,
}

#[derive(Default)]
pub struct Registry {
    documents: BTreeMap<DocumentId, Document>,
    by_key: HashMap<DocumentKey, DocumentId>,
    next_document: u64,
    next_transition: u64,
    order: Vec<DocumentId>,
    selected: Option<DocumentId>,
    suspended: bool,
}

impl Registry {
    /// Native-only installation after exact path/forge/revision proof.
    pub fn open(
        &mut self,
        key: DocumentKey,
        revision: Revision,
        source: NativeSource,
        nonce: [u8; 16],
        protocol: EditorProtocol,
    ) -> Result<Lease> {
        if !revision.valid_for(&key) || !nonzero_id(&nonce) {
            return Err(Denied::WrongRevision);
        }
        if self.by_key.contains_key(&key) {
            return Err(Denied::DuplicateDocument);
        }
        if self.documents.values().any(|doc| doc.lease.source == source) {
            return Err(Denied::StaleOwner);
        }
        if self.documents.len() >= MAX_DOCUMENTS {
            return Err(Denied::Capacity);
        }
        let id = DocumentId(self.next_document.checked_add(1).ok_or(Denied::Capacity)?);
        self.next_document = id.0;
        let lease = Lease { document: id, generation: 1, source, nonce, revision };
        self.documents.insert(id, Document {
            key: key.clone(),
            lease: lease.clone(),
            health: Health::Starting,
            protocol,
            committed: DraftSnapshot { version: 0, entries: BTreeMap::new() },
            pending: None,
            sealed_version: None,
            resources: BTreeMap::new(),
            transition: None,
            transition_destroyed: false,
            transition_dispatched: false,
            outstanding: None,
            next_sequence: 0,
            next_due_ms: 0,
            missed: 0,
        });
        self.by_key.insert(key, id);
        self.order.push(id);
        if self.selected.is_none() { self.selected = Some(id); }
        Ok(lease)
    }

    fn document(&self, id: DocumentId) -> Result<&Document> {
        self.documents.get(&id).ok_or(Denied::UnknownDocument)
    }

    fn document_mut(&mut self, id: DocumentId) -> Result<&mut Document> {
        self.documents.get_mut(&id).ok_or(Denied::UnknownDocument)
    }

    fn current_mut(&mut self, lease: &Lease, actual_source: &NativeSource) -> Result<&mut Document> {
        let doc = self.document_mut(lease.document)?;
        if &doc.lease != lease || &doc.lease.source != actual_source
            || matches!(doc.health, Health::Parked | Health::Lost | Health::Transition)
        {
            return Err(Denied::StaleOwner);
        }
        Ok(doc)
    }

    pub fn renderer_ready(&mut self, lease: &Lease, actual_source: &NativeSource) -> Result<()> {
        let doc = self.current_mut(lease, actual_source)?;
        if doc.health != Health::Starting { return Err(Denied::NotReady); }
        doc.health = Health::Ready;
        doc.reset_probes();
        Ok(())
    }

    pub fn select(&mut self, id: DocumentId) -> Result<()> {
        if !self.order.contains(&id) { return Err(Denied::UnknownDocument); }
        if self.selected == Some(id) { return Ok(()); }
        if let Some(old) = self.selected {
            self.document_mut(old)?.reset_probes();
        }
        self.document_mut(id)?.reset_probes();
        self.selected = Some(id);
        Ok(())
    }

    pub fn set_suspended(&mut self, suspended: bool) {
        self.suspended = suspended;
        for doc in self.documents.values_mut() { doc.reset_probes(); }
    }

    /// now_ms comes from native monotonic Instant, never renderer timestamps.
    pub fn next_probe(&mut self, now_ms: u64) -> Option<Probe> {
        if self.suspended { return None; }
        let id = self.selected?;
        let doc = self.documents.get_mut(&id)?;
        if !matches!(doc.health, Health::Starting | Health::Ready) { return None; }
        if let Some((_, deadline)) = doc.outstanding {
            if now_ms < deadline { return None; }
            doc.outstanding = None;
            doc.missed = doc.missed.saturating_add(1);
            if doc.missed >= MISSES_TO_SUSPECT {
                doc.health = Health::Suspect;
                return None;
            }
        }
        if now_ms < doc.next_due_ms { return None; }
        doc.next_sequence = doc.next_sequence.checked_add(1)?;
        doc.next_due_ms = now_ms.saturating_add(PROBE_INTERVAL_MS);
        doc.outstanding = Some((doc.next_sequence, now_ms.saturating_add(PROBE_TIMEOUT_MS)));
        Some(Probe { lease: doc.lease.clone(), sequence: doc.next_sequence })
    }

    pub fn acknowledge_probe(
        &mut self,
        lease: &Lease,
        actual_source: &NativeSource,
        sequence: u64,
        now_ms: u64,
    ) -> Result<()> {
        if self.suspended || self.selected != Some(lease.document) {
            return Err(Denied::StaleOwner);
        }
        let doc = self.current_mut(lease, actual_source)?;
        if doc.health != Health::Ready { return Err(Denied::NotReady); }
        let (expected, deadline) = doc.outstanding.ok_or(Denied::Sequence)?;
        if sequence != expected || now_ms >= deadline { return Err(Denied::Sequence); }
        doc.outstanding = None;
        doc.missed = 0;
        Ok(())
    }

    /// Record one complete write-ahead draft intent before editor applies it.
    /// Do not replace unacknowledged bytes, queue unbounded deltas, or accept a
    /// renderer claim of persistence. Return the exact payload for the native
    /// journal worker; applying text awaits its durable receipt.
    pub fn stage_draft_intent(
        &mut self,
        lease: &Lease,
        actual_source: &NativeSource,
        base_version: u64,
        text: String,
        record_id: [u8; 16],
    ) -> Result<PersistIntent> {
        self.stage_scoped_draft_intent(lease, actual_source, base_version, DraftSlot::Comment, text, record_id)
    }

    pub fn stage_scoped_draft_intent(
        &mut self,
        lease: &Lease,
        actual_source: &NativeSource,
        base_version: u64,
        slot: DraftSlot,
        text: String,
        record_id: [u8; 16],
    ) -> Result<PersistIntent> {
        let doc = self.current_mut(lease, actual_source)?;
        if doc.health != Health::Ready { return Err(Denied::NotReady); }
        if doc.protocol != EditorProtocol::HostAcknowledged {
            return Err(Denied::UnverifiedEditorProtocol);
        }
        if doc.pending.is_some() { return Err(Denied::PendingIntent); }
        if base_version != doc.committed.version || !nonzero_id(&record_id) {
            return Err(Denied::Sequence);
        }
        if !slot.valid() { return Err(Denied::InvalidIdentity); }
        let previous = doc.committed.entries.get(&slot).map_or(0, String::len);
        let total: usize = doc.committed.entries.values().map(String::len).sum();
        if text.len() > MAX_DRAFT_BYTES || total - previous + text.len() > MAX_DRAFT_BYTES
            || (!text.is_empty() && previous == 0 && doc.committed.entries.len() >= MAX_DRAFT_FIELDS)
        {
            return Err(Denied::Capacity);
        }
        let intent = PersistIntent {
            document: lease.document,
            revision: lease.revision.clone(),
            version: base_version.checked_add(1).ok_or(Denied::Capacity)?,
            slot,
            author_generation: lease.generation,
            record_id,
            text,
        };
        doc.pending = Some(intent.clone());
        Ok(intent)
    }

    /// Native-only: receipt generated after the durable journal write. The
    /// original renderer may be lost; accepted intent bytes still settle.
    pub fn commit_draft_receipt(&mut self, receipt: DurableReceipt) -> Result<u64> {
        let doc = self.document_mut(receipt.document)?;
        let intent = doc.pending.as_ref().ok_or(Denied::BadReceipt)?;
        if intent.document != receipt.document || intent.revision != receipt.revision
            || intent.version != receipt.version || intent.slot != receipt.slot
            || intent.author_generation != receipt.author_generation
            || intent.record_id != receipt.record_id
        {
            return Err(Denied::BadReceipt);
        }
        let intent = doc.pending.take().ok_or(Denied::BadReceipt)?;
        if intent.text.is_empty() { doc.committed.entries.remove(&intent.slot); }
        else { doc.committed.entries.insert(intent.slot, intent.text); }
        doc.committed.version = intent.version;
        Ok(doc.committed.version)
    }

    /// Snapshot remains read-only and has no mutation Lease.
    pub fn preview(&self, id: DocumentId) -> Result<Preview> {
        let doc = self.document(id)?;
        Ok(Preview {
            document: id,
            revision: doc.lease.revision.clone(),
            snapshot: doc.committed.clone(),
            journal_has_pending: doc.pending.is_some(),
        })
    }

    /// Native-only after an actual backend resource was created by an already
    /// authorized user action. Existing renderer-bound channels are marked as
    /// such until a native transfer receipt proves host ownership.
    pub fn register_resource(
        &mut self,
        lease: &Lease,
        actual_source: &NativeSource,
        resource: ResourceId,
        kind: ResourceKind,
        ownership: RegistrationOwnership,
    ) -> Result<()> {
        let doc = self.current_mut(lease, actual_source)?;
        if doc.health != Health::Ready { return Err(Denied::NotReady); }
        if doc.resources.contains_key(&resource) || resource.0 == 0 {
            return Err(Denied::DuplicateResource);
        }
        if doc.resources.len() >= MAX_RESOURCES { return Err(Denied::Capacity); }
        let (binding, transfer_receipt) = match ownership {
            RegistrationOwnership::RendererBound => (
                Binding::RendererBound { generation: lease.generation }, None,
            ),
            RegistrationOwnership::NativeJournalled { receipt } => {
                if !nonzero_id(&receipt) || doc.resources.values().any(|existing|
                    existing.transfer_receipt == Some(receipt) || existing.settle_receipt == Some(receipt))
                {
                    return Err(Denied::BadReceipt);
                }
                (Binding::HostOwned, Some(receipt))
            }
        };
        doc.resources.insert(resource, Resource {
            kind, binding, transfer_receipt, settle_receipt: None, outcome: None,
        });
        Ok(())
    }

    /// Authoritative receipt from the native resource controller, not the
    /// renderer. Transfer detaches a subscriber without cancelling its task.
    pub fn native_transfer(&mut self, receipt: TransferReceipt) -> Result<()> {
        let doc = self.document_mut(receipt.document)?;
        if doc.resources.values().any(|resource|
            resource.transfer_receipt == Some(receipt.receipt)
                || resource.settle_receipt == Some(receipt.receipt))
        { return Err(Denied::BadReceipt); }
        let resource = doc.resources.get_mut(&receipt.resource).ok_or(Denied::UnknownResource)?;
        if !nonzero_id(&receipt.receipt) || resource.kind != receipt.kind
            || resource.binding != (Binding::RendererBound { generation: receipt.from_generation })
            || resource.transfer_receipt.is_some()
        {
            return Err(Denied::BadReceipt);
        }
        resource.binding = Binding::HostOwned;
        resource.transfer_receipt = Some(receipt.receipt);
        Ok(())
    }

    /// Native completion/explicit user removal. Exact duplicates are rejected
    /// and tombstones kept so a recovered renderer cannot replay an operation.
    pub fn native_settle(&mut self, receipt: SettleReceipt) -> Result<()> {
        let doc = self.document_mut(receipt.document)?;
        if doc.resources.values().any(|resource|
            resource.transfer_receipt == Some(receipt.receipt)
                || resource.settle_receipt == Some(receipt.receipt))
        { return Err(Denied::BadReceipt); }
        let resource = doc.resources.get_mut(&receipt.resource).ok_or(Denied::UnknownResource)?;
        if !nonzero_id(&receipt.receipt) || resource.kind != receipt.kind
            || resource.binding == Binding::Settled || resource.settle_receipt.is_some()
        {
            return Err(Denied::BadReceipt);
        }
        resource.binding = Binding::Settled;
        resource.settle_receipt = Some(receipt.receipt);
        resource.outcome = Some(receipt.outcome);
        Ok(())
    }

    pub fn resource_status(&self, id: DocumentId) -> Result<Vec<ResourceStatus>> {
        Ok(self.document(id)?.resources.iter().map(|(id, resource)| ResourceStatus {
            id: *id, kind: resource.kind, binding: resource.binding, outcome: resource.outcome,
        }).collect())
    }

    /// Only managed host-write-ahead editors can seal. Existing legacy
    /// editors cannot prove they have no unsent local edit; never destroy them
    /// solely on heartbeat absence. Renderer seal is accepted only when native
    /// editor integration provides a trusted quiescence checkpoint.
    pub fn seal_checkpoint(
        &mut self,
        lease: &Lease,
        actual_source: &NativeSource,
        durable_version: u64,
    ) -> Result<()> {
        let doc = self.current_mut(lease, actual_source)?;
        if !matches!(doc.health, Health::Ready | Health::Suspect) {
            return Err(Denied::NotReady);
        }
        if doc.protocol != EditorProtocol::HostAcknowledged {
            return Err(Denied::UnverifiedEditorProtocol);
        }
        if doc.pending.is_some() { return Err(Denied::PendingIntent); }
        if durable_version != doc.committed.version { return Err(Denied::Sequence); }
        doc.sealed_version = Some(durable_version);
        doc.health = Health::Sealed;
        doc.reset_probes();
        Ok(())
    }

    /// Native process termination observation; no resource cancellation.
    pub fn native_lost(&mut self, evidence: NativeDestroyed) -> Result<()> {
        let doc = self.document_mut(evidence.document)?;
        if doc.lease.generation != evidence.generation || doc.lease.source != evidence.source
            || doc.health == Health::Parked
        {
            return Err(Denied::StaleOwner);
        }
        if doc.health == Health::Transition {
            doc.transition_destroyed = true;
            return Ok(());
        }
        doc.health = Health::Lost;
        doc.reset_probes();
        Ok(())
    }

    fn safe_to_replace(doc: &Document) -> Result<()> {
        if doc.protocol != EditorProtocol::HostAcknowledged {
            return Err(Denied::UnverifiedEditorProtocol);
        }
        if doc.pending.is_some() { return Err(Denied::PendingIntent); }
        if doc.has_renderer_bound() { return Err(Denied::RendererBoundResource); }
        match doc.health {
            Health::Lost => Ok(()),
            Health::Sealed if doc.sealed_version == Some(doc.committed.version) => Ok(()),
            Health::Suspect | Health::Ready => Err(Denied::NeedsCheckpoint),
            Health::Transition => Err(Denied::TransitionInProgress),
            _ => Err(Denied::NoFailure),
        }
    }

    pub fn recovery_offer(&self, id: DocumentId) -> Result<RecoveryOffer> {
        let doc = self.document(id)?;
        if matches!(doc.health, Health::Ready | Health::Starting | Health::Parked) {
            return Ok(RecoveryOffer::NoFailure);
        }
        Ok(match Self::safe_to_replace(doc) {
            Ok(()) => RecoveryOffer::ReplaceAvailable,
            Err(reason) => RecoveryOffer::ReadOnlyPreview(reason),
        })
    }

    /// Explicit native user decision only; no renderer-accessible command.
    /// Reserve a two-phase transition; the native adapter must observe exact
    /// destruction (or prior actual loss) before issuing completion receipt.
    /// Host-owned ongoing resources can survive renderer replacement. Close
    /// remains denied while any resource is unsettled.
    pub fn reserve_transition(&mut self, id: DocumentId, kind: TransitionKind) -> Result<TransitionTicket> {
        {
            let doc = self.document(id)?;
            Self::safe_to_replace(doc)?;
            if kind == TransitionKind::Close && doc.has_unsettled() {
                return Err(Denied::NativeOwnerStillRunning);
            }
        }
        let serial = self.next_transition.checked_add(1).ok_or(Denied::Capacity)?;
        self.next_transition = serial;
        let doc = self.document_mut(id)?;
        let ticket = TransitionTicket {
            document: id, generation: doc.lease.generation, kind, serial,
            old_source: doc.lease.source.clone(), previous: doc.health,
        };
        doc.transition_destroyed = ticket.previous == Health::Lost;
        doc.transition_dispatched = false;
        doc.transition = Some(ticket.clone());
        doc.health = Health::Transition;
        doc.reset_probes();
        Ok(ticket)
    }

    pub fn cancel_transition(&mut self, ticket: &TransitionTicket) -> Result<()> {
        let doc = self.document_mut(ticket.document)?;
        if doc.transition.as_ref() != Some(ticket)
            || (doc.transition_dispatched && !doc.transition_destroyed)
        {
            return Err(Denied::StaleTransition);
        }
        // If the old renderer was destroyed before replacement creation failed,
        // return to Lost, not the previous live/sealed state. A fresh explicit
        // decision can retry; the old owner must never be resurrected.
        doc.health = if doc.transition_destroyed { Health::Lost } else { ticket.previous };
        doc.transition = None;
        doc.transition_destroyed = false;
        doc.transition_dispatched = false;
        doc.reset_probes();
        Ok(())
    }

    /// Called by native actor immediately before dispatching a destructive
    /// fixture request. Cancellation cannot race this permit while in flight.
    pub fn authorize_native_destroy(&mut self, ticket: &TransitionTicket) -> Result<NativeDestroyPermit> {
        let doc = self.document_mut(ticket.document)?;
        if doc.transition.as_ref() != Some(ticket) || doc.transition_destroyed
            || doc.transition_dispatched || !ticket.requires_native_destroy()
        { return Err(Denied::StaleTransition); }
        doc.transition_dispatched = true;
        Ok(NativeDestroyPermit { ticket: ticket.clone() })
    }

    /// Native worker returns the unconsumed permit if the destroy request was
    /// definitively refused. An actual Destroyed event wins over refusal.
    pub fn native_destroy_refused(&mut self, permit: NativeDestroyPermit) -> Result<()> {
        let ticket = permit.ticket;
        let doc = self.document_mut(ticket.document)?;
        if doc.transition.as_ref() != Some(&ticket) || !doc.transition_dispatched
            || doc.transition_destroyed
        { return Err(Denied::StaleTransition); }
        doc.transition_dispatched = false;
        Ok(())
    }

    fn complete_transition(
        &mut self,
        ticket: &TransitionTicket,
        evidence: &NativeDestroyed,
    ) -> Result<()> {
        let doc = self.document(ticket.document)?;
        if doc.transition.as_ref() != Some(ticket) || !doc.transition_destroyed
            || evidence.document != ticket.document
            || evidence.generation != ticket.generation
            || evidence.source != ticket.old_source
        {
            return Err(Denied::StaleTransition);
        }
        Ok(())
    }

    /// New source is assigned by native adapter, but old generation is fenced
    /// before new Lease is returned. Host journal and resources remain intact.
    pub fn finish_replace(
        &mut self,
        ticket: &TransitionTicket,
        evidence: &NativeDestroyed,
        new_source: NativeSource,
        nonce: [u8; 16],
    ) -> Result<Lease> {
        self.complete_transition(ticket, evidence)?;
        if self.documents.values().any(|doc| doc.lease.source == new_source) {
            return Err(Denied::StaleOwner);
        }
        if ticket.kind != TransitionKind::Replace || !nonzero_id(&nonce)
            || new_source == ticket.old_source
        {
            return Err(Denied::StaleTransition);
        }
        let doc = self.document_mut(ticket.document)?;
        let generation = doc.lease.generation.checked_add(1).ok_or(Denied::Capacity)?;
        let new = Lease { document: ticket.document, generation, source: new_source,
            nonce, revision: doc.lease.revision.clone() };
        doc.lease = new.clone();
        doc.transition = None;
        doc.transition_destroyed = false;
        doc.transition_dispatched = false;
        doc.health = Health::Starting;
        doc.sealed_version = None;
        doc.reset_probes();
        Ok(new)
    }

    pub fn finish_close(&mut self, ticket: &TransitionTicket, evidence: &NativeDestroyed) -> Result<()> {
        self.complete_transition(ticket, evidence)?;
        if ticket.kind != TransitionKind::Close { return Err(Denied::StaleTransition); }
        let doc = self.document_mut(ticket.document)?;
        if doc.pending.is_some() || doc.has_unsettled() { return Err(Denied::NativeOwnerStillRunning); }
        doc.transition = None;
        doc.transition_destroyed = false;
        doc.transition_dispatched = false;
        doc.health = Health::Parked;
        doc.reset_probes();
        self.order.retain(|id| *id != ticket.document);
        if self.selected == Some(ticket.document) { self.selected = self.order.last().copied(); }
        Ok(())
    }

    /// Reopen the same exact parked revision as a new owner generation. A
    /// revision change needs explicit migration, never silent draft retarget.
    pub fn reopen(
        &mut self, id: DocumentId, key: &DocumentKey, revision: &Revision,
        source: NativeSource, nonce: [u8; 16],
    ) -> Result<Lease> {
        if self.documents.values().any(|doc| doc.lease.source == source) {
            return Err(Denied::StaleOwner);
        }
        let doc = self.document_mut(id)?;
        if doc.health != Health::Parked || &doc.key != key || &doc.lease.revision != revision
            || !nonzero_id(&nonce) || source == doc.lease.source
        {
            return Err(Denied::StaleOwner);
        }
        if doc.pending.is_some() || doc.has_unsettled() { return Err(Denied::NativeOwnerStillRunning); }
        let generation = doc.lease.generation.checked_add(1).ok_or(Denied::Capacity)?;
        let lease = Lease { document: id, generation, source, nonce, revision: revision.clone() };
        doc.lease = lease.clone();
        doc.health = Health::Starting;
        doc.sealed_version = None;
        doc.reset_probes();
        self.order.push(id);
        if self.selected.is_none() { self.selected = Some(id); }
        Ok(lease)
    }

    pub fn shell_snapshot(&self) -> ShellSnapshot {
        ShellSnapshot {
            selected: self.selected,
            tabs: self.order.iter().filter_map(|id| self.documents.get(id).map(|doc| ShellTab {
                id: *id, health: doc.health, pending_draft: doc.pending.is_some(),
                renderer_bound_resources: doc.has_renderer_bound(),
                unsettled_resources: doc.has_unsettled(),
            })).collect(),
        }
    }
}

// Native control path uses a bounded non-blocking queue, not app.emit into
// a hung view. The host actor owns Registry. No renderer IPC accepts these
// commands; menu callback uses host-selected document rather than payload id.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum NativeControl {
    NextTab,
    InspectRecovery,
    RequestClose,
}

#[derive(Clone, Debug, Eq, PartialEq)]
pub struct NativeDecisionTarget {
    pub document: DocumentId,
    pub generation: u64,
    pub revision: Revision,
}

#[derive(Clone, Debug, Eq, PartialEq)]
pub enum NativeNotice {
    Selection(ShellSnapshot),
    Recovery { target: NativeDecisionTarget, offer: RecoveryOffer },
    CloseNeedsCheckpoint(DocumentId),
    CloseBlocked { document: DocumentId, reason: Denied },
    CloseCanReserve(NativeDecisionTarget),
    NoDocument,
}

#[derive(Clone)]
pub struct NativeControlSender(SyncSender<NativeControl>);
pub struct NativeControlInbox(Receiver<NativeControl>);

pub fn native_control_queue() -> (NativeControlSender, NativeControlInbox) {
    let (tx, rx) = mpsc::sync_channel(MAX_NATIVE_CONTROL_QUEUE);
    (NativeControlSender(tx), NativeControlInbox(rx))
}

impl NativeControlSender {
    pub fn try_send(&self, action: NativeControl) -> std::result::Result<(), TrySendError<NativeControl>> {
        self.0.try_send(action)
    }
}

impl NativeControlInbox {
    pub fn try_next(&self) -> std::result::Result<NativeControl, TryRecvError> { self.0.try_recv() }
}

impl Registry {
    /// Capture exact target when native confirmation/recovery UI opens.
    pub fn native_decision_target(&self, id: DocumentId) -> Result<NativeDecisionTarget> {
        let doc = self.document(id)?;
        Ok(NativeDecisionTarget {
            document: id, generation: doc.lease.generation,
            revision: doc.lease.revision.clone(),
        })
    }

    /// Called only by the trusted native UI after explicit user confirmation.
    /// A dialog that remained open across close/reopen cannot affect its new
    /// incarnation or another revision. Re-evaluate all resource/intent checks.
    pub fn reserve_native_decision(
        &mut self, target: &NativeDecisionTarget, kind: TransitionKind,
    ) -> Result<TransitionTicket> {
        if &self.native_decision_target(target.document)? != target {
            return Err(Denied::StaleTransition);
        }
        self.reserve_transition(target.document, kind)
    }

    /// Pure native actor dispatch. No destructive effect is launched here.
    /// Close/recovery requires subsequent explicit native decision/receipts.
    pub fn native_control(&mut self, action: NativeControl) -> NativeNotice {
        let Some(id) = self.selected else { return NativeNotice::NoDocument; };
        match action {
            NativeControl::NextTab => {
                let Some(index) = self.order.iter().position(|entry| *entry == id) else {
                    return NativeNotice::NoDocument;
                };
                let next = self.order[(index + 1) % self.order.len()];
                let _ = self.select(next);
                NativeNotice::Selection(self.shell_snapshot())
            }
            NativeControl::InspectRecovery => {
                let Ok(target) = self.native_decision_target(id) else { return NativeNotice::NoDocument; };
                NativeNotice::Recovery {
                    target,
                    offer: self.recovery_offer(id).unwrap_or(RecoveryOffer::NoFailure),
                }
            },
            NativeControl::RequestClose => {
                let Ok(doc) = self.document(id) else { return NativeNotice::NoDocument; };
                if doc.has_unsettled() {
                    return NativeNotice::CloseBlocked { document: id, reason: Denied::NativeOwnerStillRunning };
                }
                match Self::safe_to_replace(doc) {
                    Ok(()) => match self.native_decision_target(id) {
                        Ok(target) => NativeNotice::CloseCanReserve(target),
                        Err(_) => NativeNotice::NoDocument,
                    },
                    Err(Denied::NeedsCheckpoint) => NativeNotice::CloseNeedsCheckpoint(id),
                    Err(reason) => NativeNotice::CloseBlocked { document: id, reason },
                }
            }
        }
    }
}

#[cfg(test)]
#[path = "host_registry_tests.rs"]
mod tests;
