use super::*;

fn rev() -> Revision {
    Revision::Review { base: "a".repeat(40), head: "b".repeat(40), lens: Lens::Origin }
}
fn key(number: u64) -> DocumentKey {
    DocumentKey::verified_review(
        Provider::GitLab, "git.example.test".into(), "demo/repo".into(), number,
        "/synthetic/repo".into(),
    ).unwrap()
}
fn source(number: u64) -> NativeSource {
    NativeSource::assigned(format!("synthetic-view-{number}"), number).unwrap()
}
fn nonce(number: u8) -> [u8; 16] { [number; 16] }
fn register(registry: &mut Registry, number: u64, protocol: EditorProtocol) -> Lease {
    let lease = registry.open(key(number), rev(), source(number), nonce(number as u8), protocol).unwrap();
    registry.renderer_ready(&lease, lease.source()).unwrap();
    lease
}
fn destroyed(lease: &Lease) -> NativeDestroyed {
    NativeDestroyed {
        document: lease.document, generation: lease.generation, source: lease.source().clone(),
    }
}
fn receipt(intent: &PersistIntent) -> DurableReceipt {
    DurableReceipt {
        document: intent.document, revision: intent.revision.clone(), version: intent.version,
        slot: intent.slot.clone(),
        author_generation: intent.author_generation(), record_id: intent.record_id(),
    }
}
fn hold(registry: &mut Registry, lease: &Lease, id: u64, kind: ResourceKind, host_owned: bool) {
    let ownership = if host_owned { RegistrationOwnership::NativeJournalled { receipt: nonce(id as u8) } }
        else { RegistrationOwnership::RendererBound };
    registry.register_resource(lease, lease.source(), ResourceId(id), kind, ownership).unwrap()
}
fn settle(registry: &mut Registry, doc: DocumentId, id: u64, kind: ResourceKind, n: u8) {
    registry.native_settle(SettleReceipt {
        document: doc, resource: ResourceId(id), kind, receipt: nonce(n), outcome: NativeOutcome::Completed,
    }).unwrap();
}

#[test]
fn exact_document_and_revision_kind_are_distinct() {
    let mut r = Registry::default();
    let a = register(&mut r, 1, EditorProtocol::HostAcknowledged);
    let repo = DocumentKey::verified_repository("/synthetic/repo".into()).unwrap();
    assert!(matches!(r.open(repo.clone(), rev(), source(2), nonce(2), EditorProtocol::HostAcknowledged),
        Err(Denied::WrongRevision)));
    let repo_rev = Revision::Repository { head: "b".repeat(40), index_generation: 2, worktree_generation: 3 };
    let b = r.open(repo, repo_rev, source(2), nonce(2), EditorProtocol::HostAcknowledged).unwrap();
    assert_ne!(a.document, b.document);
    let provider_distinct = DocumentKey::verified_review(
        Provider::GitHub, "git.example.test".into(), "demo/repo".into(), 1,
        "/synthetic/repo".into(),
    ).unwrap();
    assert!(r.open(provider_distinct, rev(), source(3), nonce(3), EditorProtocol::HostAcknowledged).is_ok());
    let case_distinct = DocumentKey::verified_review(
        Provider::GitLab, "git.example.test".into(), "demo/Repo".into(), 1,
        "/synthetic/repo".into(),
    ).unwrap();
    assert!(r.open(case_distinct, rev(), source(4), nonce(4), EditorProtocol::HostAcknowledged).is_ok());
    assert!(matches!(r.open(key(1), rev(), source(5), nonce(5), EditorProtocol::HostAcknowledged),
        Err(Denied::DuplicateDocument)));
    let bad = Revision::Review { base: "main".into(), head: "b".repeat(40), lens: Lens::Origin };
    assert!(matches!(r.open(key(6), bad, source(6), nonce(6), EditorProtocol::HostAcknowledged),
        Err(Denied::WrongRevision)));
}

#[test]
fn source_incarnation_cannot_be_reused_or_spoofed() {
    let mut r = Registry::default();
    let a = register(&mut r, 1, EditorProtocol::HostAcknowledged);
    assert!(matches!(r.open(key(2), rev(), source(1), nonce(2), EditorProtocol::HostAcknowledged),
        Err(Denied::StaleOwner)));
    let forged_src = source(2);
    assert!(matches!(r.stage_draft_intent(&a, &forged_src, 0, "spoof".into(), nonce(2)),
        Err(Denied::StaleOwner)));
    let mut forged = a.clone();
    forged.nonce = nonce(7);
    assert!(matches!(r.stage_draft_intent(&forged, a.source(), 0, "spoof".into(), nonce(2)),
        Err(Denied::StaleOwner)));
    forged = a.clone();
    forged.revision = Revision::Review { base: "a".repeat(40), head: "c".repeat(40), lens: Lens::Origin };
    assert!(matches!(r.stage_draft_intent(&forged, a.source(), 0, "spoof".into(), nonce(2)),
        Err(Denied::StaleOwner)));
}

#[test]
fn unapplied_text_intent_is_never_overwritten_or_dropped() {
    let mut r = Registry::default();
    let a = register(&mut r, 1, EditorProtocol::HostAcknowledged);
    let first = r.stage_draft_intent(&a, a.source(), 0, "first".into(), nonce(10)).unwrap();
    let preview = r.preview(a.document).unwrap();
    assert_eq!(preview.snapshot.version, 0);
    assert_eq!(preview.snapshot.text(), "");
    assert!(preview.journal_has_pending);
    assert!(matches!(r.stage_draft_intent(&a, a.source(), 0, "replace".into(), nonce(11)),
        Err(Denied::PendingIntent)));
    assert_eq!(first.text(), "first");
    let mut bad = receipt(&first);
    bad.record_id = nonce(11);
    assert_eq!(r.commit_draft_receipt(bad), Err(Denied::BadReceipt));
    r.native_lost(destroyed(&a)).unwrap();
    assert_eq!(r.recovery_offer(a.document).unwrap(), RecoveryOffer::ReadOnlyPreview(Denied::PendingIntent));
    assert!(matches!(r.reserve_transition(a.document, TransitionKind::Replace), Err(Denied::PendingIntent)));
    // Trusted journal worker settles the accepted old-generation intent even
    // though its renderer died before receiving the acknowledgement.
    assert_eq!(r.commit_draft_receipt(receipt(&first)), Ok(1));
    assert_eq!(r.preview(a.document).unwrap().snapshot.text(), "first");
    let ticket = r.reserve_transition(a.document, TransitionKind::Replace).unwrap();
    assert!(!ticket.requires_native_destroy());
    let b = r.finish_replace(&ticket, &destroyed(&a), source(2), nonce(2)).unwrap();
    assert_eq!(b.generation, 2);
    assert_eq!(r.preview(b.document).unwrap().snapshot.version, 1);
    assert_eq!(r.preview(b.document).unwrap().snapshot.text(), "first");
    assert_eq!(r.commit_draft_receipt(receipt(&first)), Err(Denied::BadReceipt));
    assert!(matches!(r.stage_draft_intent(&a, a.source(), 1, "stale".into(), nonce(12)),
        Err(Denied::StaleOwner)));
    r.renderer_ready(&b, b.source()).unwrap();
    let next = r.stage_draft_intent(&b, b.source(), 1, "second".into(), nonce(12)).unwrap();
    assert_eq!(r.commit_draft_receipt(receipt(&next)), Ok(2));
}

#[test]
fn native_receipt_must_match_all_intent_coordinates() {
    let mut r = Registry::default();
    let a = register(&mut r, 1, EditorProtocol::HostAcknowledged);
    let b = register(&mut r, 2, EditorProtocol::HostAcknowledged);
    let intent = r.stage_draft_intent(&a, a.source(), 0, "draft".into(), nonce(10)).unwrap();
    let mut wrong = receipt(&intent);
    wrong.document = b.document;
    assert_eq!(r.commit_draft_receipt(wrong), Err(Denied::BadReceipt));
    wrong = receipt(&intent);
    wrong.version = 2;
    assert_eq!(r.commit_draft_receipt(wrong), Err(Denied::BadReceipt));
    wrong = receipt(&intent);
    wrong.author_generation = 2;
    assert_eq!(r.commit_draft_receipt(wrong), Err(Denied::BadReceipt));
    wrong = receipt(&intent);
    wrong.revision = Revision::Review { base: "a".repeat(40), head: "b".repeat(40), lens: Lens::Upstream };
    assert_eq!(r.commit_draft_receipt(wrong), Err(Denied::BadReceipt));
    assert!(r.preview(a.document).unwrap().journal_has_pending);
    assert_eq!(r.commit_draft_receipt(receipt(&intent)), Ok(1));
}

#[test]
fn draft_bounds_and_base_version_protect_journal() {
    let mut r = Registry::default();
    let a = register(&mut r, 1, EditorProtocol::HostAcknowledged);
    assert!(matches!(r.stage_draft_intent(&a, a.source(), 1, "future".into(), nonce(10)),
        Err(Denied::Sequence)));
    assert!(matches!(r.stage_draft_intent(&a, a.source(), 0, "x".repeat(MAX_DRAFT_BYTES + 1), nonce(10)),
        Err(Denied::Capacity)));
    assert!(matches!(r.stage_draft_intent(&a, a.source(), 0, "body".into(), [0;16]),
        Err(Denied::Sequence)));
    assert!(!r.preview(a.document).unwrap().journal_has_pending);
}

#[test]
fn legacy_editor_can_switch_away_or_preview_never_destructive_retry() {
    let mut r = Registry::default();
    let a = register(&mut r, 1, EditorProtocol::LegacyUnverified);
    let b = register(&mut r, 2, EditorProtocol::HostAcknowledged);
    assert!(matches!(r.stage_draft_intent(&a, a.source(), 0, "legacy".into(), nonce(3)),
        Err(Denied::UnverifiedEditorProtocol)));
    assert_eq!(r.seal_checkpoint(&a, a.source(), 0), Err(Denied::UnverifiedEditorProtocol));
    assert!(matches!(r.native_control(NativeControl::NextTab),
        NativeNotice::Selection(snapshot) if snapshot.selected == Some(b.document)));
    r.native_lost(destroyed(&a)).unwrap();
    assert_eq!(r.recovery_offer(a.document).unwrap(), RecoveryOffer::ReadOnlyPreview(Denied::UnverifiedEditorProtocol));
    assert!(r.preview(a.document).is_ok()); // not a Lease
    assert!(matches!(r.reserve_transition(a.document, TransitionKind::Replace),
        Err(Denied::UnverifiedEditorProtocol)));
}

#[test]
fn live_suspect_renderer_requires_quiescent_checkpoint_before_destroy() {
    let mut r = Registry::default();
    let a = register(&mut r, 1, EditorProtocol::HostAcknowledged);
    for now in [0, 201, 402, 603] { let _ = r.next_probe(now); }
    assert_eq!(r.recovery_offer(a.document).unwrap(), RecoveryOffer::ReadOnlyPreview(Denied::NeedsCheckpoint));
    assert!(matches!(r.reserve_transition(a.document, TransitionKind::Replace), Err(Denied::NeedsCheckpoint)));
    r.seal_checkpoint(&a, a.source(), 0).unwrap();
    assert_eq!(r.recovery_offer(a.document).unwrap(), RecoveryOffer::ReplaceAvailable);
    let ticket = r.reserve_transition(a.document, TransitionKind::Replace).unwrap();
    assert!(ticket.requires_native_destroy());
    // Ticket alone is not proof that native renderer is gone.
    assert!(matches!(r.finish_replace(&ticket, &destroyed(&a), source(2), nonce(2)),
        Err(Denied::StaleTransition)));
    r.native_lost(destroyed(&a)).unwrap();
    r.cancel_transition(&ticket).unwrap();
    assert_eq!(r.shell_snapshot().tabs[0].health, Health::Lost);
    assert!(matches!(r.finish_replace(&ticket, &destroyed(&a), source(2), nonce(2)), Err(Denied::StaleTransition)));
    let retry = r.reserve_transition(a.document, TransitionKind::Replace).unwrap();
    let b = r.finish_replace(&retry, &destroyed(&a), source(2), nonce(2)).unwrap();
    assert_eq!(b.generation, 2);
}

#[test]
fn renderer_bound_image_ai_pty_and_write_require_actual_native_transfer() {
    let mut r = Registry::default();
    let a = register(&mut r, 1, EditorProtocol::HostAcknowledged);
    let kinds = [ResourceKind::StagedImage, ResourceKind::AiSession, ResourceKind::Pty, ResourceKind::NativeMutation];
    for (i, kind) in kinds.into_iter().enumerate() { hold(&mut r, &a, (i + 1) as u64, kind, false); }
    r.native_lost(destroyed(&a)).unwrap();
    assert_eq!(r.recovery_offer(a.document).unwrap(), RecoveryOffer::ReadOnlyPreview(Denied::RendererBoundResource));
    assert!(matches!(r.reserve_transition(a.document, TransitionKind::Replace), Err(Denied::RendererBoundResource)));
    let wrong = TransferReceipt { document: a.document, resource: ResourceId(1), kind: ResourceKind::AiSession,
        from_generation: 1, receipt: nonce(20) };
    assert_eq!(r.native_transfer(wrong), Err(Denied::BadReceipt));
    for (i, kind) in kinds.into_iter().enumerate() {
        let transfer = TransferReceipt { document: a.document, resource: ResourceId((i+1) as u64), kind,
            from_generation: 1, receipt: nonce((20+i) as u8) };
        r.native_transfer(transfer.clone()).unwrap();
        assert_eq!(r.native_transfer(transfer), Err(Denied::BadReceipt));
    }
    assert_eq!(r.recovery_offer(a.document).unwrap(), RecoveryOffer::ReplaceAvailable);
    assert!(matches!(r.reserve_transition(a.document, TransitionKind::Close), Err(Denied::NativeOwnerStillRunning)));
    let ticket = r.reserve_transition(a.document, TransitionKind::Replace).unwrap();
    let b = r.finish_replace(&ticket, &destroyed(&a), source(2), nonce(2)).unwrap();
    r.renderer_ready(&b, b.source()).unwrap();
    let snap = r.shell_snapshot();
    assert!(snap.tabs[0].unsettled_resources);
    assert!(!snap.tabs[0].renderer_bound_resources);
    // Existing native mutation has not been auto-resubmitted or forgotten.
    assert_eq!(r.register_resource(&b, b.source(), ResourceId(4), ResourceKind::NativeMutation, RegistrationOwnership::NativeJournalled { receipt: nonce(4) }),
        Err(Denied::DuplicateResource));
    settle(&mut r, b.document, 4, ResourceKind::NativeMutation, 30);
    assert_eq!(r.native_settle(SettleReceipt { document:b.document, resource:ResourceId(4),
        kind:ResourceKind::NativeMutation, receipt:nonce(31), outcome:NativeOutcome::Completed }), Err(Denied::BadReceipt));
    for (i, kind) in kinds.into_iter().take(3).enumerate() {
        settle(&mut r, b.document, (i+1) as u64, kind, (40+i) as u8);
    }
    assert!(!r.shell_snapshot().tabs[0].unsettled_resources);
    assert_eq!(r.resource_status(b.document).unwrap().last().unwrap().outcome, Some(NativeOutcome::Completed));
}

#[test]
fn native_resource_receipt_cannot_be_reused_for_another_resource() {
    let mut r = Registry::default();
    let a = register(&mut r, 1, EditorProtocol::HostAcknowledged);
    hold(&mut r, &a, 1, ResourceKind::AiSession, false);
    hold(&mut r, &a, 2, ResourceKind::Pty, false);
    r.native_transfer(TransferReceipt { document:a.document, resource:ResourceId(1),
        kind:ResourceKind::AiSession, from_generation:1, receipt:nonce(7) }).unwrap();
    assert_eq!(r.native_transfer(TransferReceipt { document:a.document, resource:ResourceId(2),
        kind:ResourceKind::Pty, from_generation:1, receipt:nonce(7) }), Err(Denied::BadReceipt));
    assert_eq!(r.native_settle(SettleReceipt { document:a.document, resource:ResourceId(2),
        kind:ResourceKind::Pty, receipt:nonce(7), outcome:NativeOutcome::Completed }), Err(Denied::BadReceipt));
}

#[test]
fn close_and_reopen_require_exact_native_destroy_then_new_generation() {
    let mut r = Registry::default();
    let a = register(&mut r, 1, EditorProtocol::HostAcknowledged);
    let b = register(&mut r, 2, EditorProtocol::HostAcknowledged);
    assert_eq!(r.native_control(NativeControl::RequestClose), NativeNotice::CloseNeedsCheckpoint(a.document));
    let intent = r.stage_draft_intent(&a, a.source(), 0, "keep".into(), nonce(7)).unwrap();
    assert_eq!(r.seal_checkpoint(&a, a.source(), 0), Err(Denied::PendingIntent));
    r.commit_draft_receipt(receipt(&intent)).unwrap();
    r.seal_checkpoint(&a, a.source(), 1).unwrap();
    let target = r.native_decision_target(a.document).unwrap();
    assert_eq!(r.native_control(NativeControl::RequestClose), NativeNotice::CloseCanReserve(target.clone()));
    assert!(matches!(r.stage_draft_intent(&a, a.source(), 1, "new".into(), nonce(8)), Err(Denied::NotReady)));
    let cancelled = r.reserve_transition(a.document, TransitionKind::Close).unwrap();
    r.cancel_transition(&cancelled).unwrap();
    let ticket = r.reserve_transition(a.document, TransitionKind::Close).unwrap();
    assert_eq!(r.finish_close(&cancelled, &destroyed(&a)), Err(Denied::StaleTransition));
    assert_eq!(r.finish_close(&ticket, &destroyed(&a)), Err(Denied::StaleTransition));
    assert_eq!(r.native_lost(NativeDestroyed { document:a.document, generation:a.generation,source:source(99) }),
        Err(Denied::StaleOwner));
    r.native_lost(destroyed(&a)).unwrap();
    r.finish_close(&ticket, &destroyed(&a)).unwrap();
    assert_eq!(r.shell_snapshot().selected, Some(b.document));
    assert_eq!(r.select(a.document), Err(Denied::UnknownDocument));
    let wrong = Revision::Review { base:"a".repeat(40), head:"c".repeat(40), lens:Lens::Origin };
    assert!(matches!(r.reopen(a.document, &key(1), &wrong, source(3), nonce(3)), Err(Denied::StaleOwner)));
    let new = r.reopen(a.document, &key(1), &rev(), source(3), nonce(3)).unwrap();
    assert_eq!(new.generation, 2);
    assert_eq!(r.preview(new.document).unwrap().snapshot.text(), "keep");
    assert_eq!(r.renderer_ready(&a, a.source()), Err(Denied::StaleOwner));
    assert!(matches!(r.reserve_native_decision(&target, TransitionKind::Close), Err(Denied::StaleTransition)));
}

#[test]
fn twenty_contexts_only_selected_owner_gets_rate_limited_probe() {
    let mut r = Registry::default();
    let leases: Vec<Lease> = (1..=20).map(|i| register(&mut r, i, EditorProtocol::HostAcknowledged)).collect();
    for (index, lease) in leases.iter().enumerate() {
        let now = index as u64 * 1000;
        r.select(lease.document).unwrap();
        let p = r.next_probe(now).unwrap();
        assert!(&p.lease == lease);
        assert!(r.next_probe(now + 1).is_none());
        assert_eq!(r.documents.values().filter(|d| d.outstanding.is_some()).count(), 1);
        r.acknowledge_probe(lease, lease.source(), p.sequence, now + 2).unwrap();
        assert!(r.next_probe(now + 99).is_none());
    }
    assert_eq!(r.shell_snapshot().tabs.len(), 20);
    r.set_suspended(true);
    assert!(r.next_probe(100_000).is_none());
    r.set_suspended(false);
    assert!(r.next_probe(100_001).is_some());
}

#[test]
fn old_late_probe_cannot_revive_suspect_or_hidden() {
    let mut r = Registry::default();
    let a = register(&mut r, 1, EditorProtocol::HostAcknowledged);
    let b = register(&mut r, 2, EditorProtocol::HostAcknowledged);
    let p = r.next_probe(0).unwrap();
    r.select(b.document).unwrap();
    assert_eq!(r.acknowledge_probe(&a, a.source(), p.sequence, 1), Err(Denied::StaleOwner));
    r.select(a.document).unwrap();
    let p2 = r.next_probe(10).unwrap();
    assert_eq!(r.acknowledge_probe(&a, a.source(), p2.sequence, 210), Err(Denied::Sequence));
    for now in [211, 412, 613] { let _ = r.next_probe(now); }
    assert_eq!(r.acknowledge_probe(&a, a.source(), p2.sequence, 614), Err(Denied::NotReady));
    assert_eq!(r.shell_snapshot().tabs[0].health, Health::Suspect);
}

#[test]
fn bounded_native_menu_queue_switches_without_renderer_receipt() {
    let mut r = Registry::default();
    let a = register(&mut r, 1, EditorProtocol::HostAcknowledged);
    let b = register(&mut r, 2, EditorProtocol::HostAcknowledged);
    for now in [0, 201, 402, 603] { let _ = r.next_probe(now); }
    let (sender, inbox) = native_control_queue();
    for _ in 0..MAX_NATIVE_CONTROL_QUEUE { sender.try_send(NativeControl::NextTab).unwrap(); }
    assert!(matches!(sender.try_send(NativeControl::NextTab), Err(TrySendError::Full(_))));
    let command = inbox.try_next().unwrap();
    assert_eq!(command, NativeControl::NextTab);
    assert!(matches!(r.native_control(command), NativeNotice::Selection(snapshot)
        if snapshot.selected == Some(b.document)));
    assert_eq!(r.shell_snapshot().tabs[0].health, Health::Suspect);
    assert_eq!(r.shell_snapshot().tabs[0].id, a.document);
    sender.try_send(NativeControl::InspectRecovery).unwrap();
}

#[test]
fn scoped_comment_description_thread_chat_drafts_do_not_overwrite_each_other() {
    let mut r = Registry::default();
    let a = register(&mut r, 1, EditorProtocol::HostAcknowledged);
    let fields = [
        DraftSlot::Comment, DraftSlot::Description,
        DraftSlot::Thread("synthetic-discussion".into()),
        DraftSlot::ChatComposer("synthetic-session".into()),
    ];
    for (i, slot) in fields.iter().enumerate() {
        let intent = r.stage_scoped_draft_intent(
            &a, a.source(), i as u64, slot.clone(), format!("draft-{i}"), nonce((10+i) as u8),
        ).unwrap();
        let mut wrong = receipt(&intent);
        wrong.slot = DraftSlot::Thread("wrong-thread".into());
        assert_eq!(r.commit_draft_receipt(wrong), Err(Denied::BadReceipt));
        assert_eq!(r.commit_draft_receipt(receipt(&intent)), Ok(i as u64 + 1));
    }
    let p = r.preview(a.document).unwrap();
    assert_eq!(p.snapshot.version, 4);
    for (i, slot) in fields.iter().enumerate() {
        let expected = format!("draft-{i}");
        assert_eq!(p.snapshot.field(slot), Some(expected.as_str()));
    }
    // Explicit empty intent clears exactly one slot, not other drafts.
    let clear = r.stage_scoped_draft_intent(
        &a, a.source(), 4, fields[2].clone(), String::new(), nonce(14),
    ).unwrap();
    r.commit_draft_receipt(receipt(&clear)).unwrap();
    let p = r.preview(a.document).unwrap();
    assert_eq!(p.snapshot.field(&fields[2]), None);
    assert_eq!(p.snapshot.field(&fields[3]), Some("draft-3"));
    assert_eq!(p.snapshot.fields().count(), 3);
}

#[test]
fn native_owned_registration_requires_distinct_receipt_and_retains_outcome() {
    let mut r = Registry::default();
    let a = register(&mut r, 1, EditorProtocol::HostAcknowledged);
    assert_eq!(r.register_resource(&a, a.source(), ResourceId(1), ResourceKind::NativeMutation,
        RegistrationOwnership::NativeJournalled { receipt:[0;16] }), Err(Denied::BadReceipt));
    hold(&mut r, &a, 1, ResourceKind::NativeMutation, true);
    assert_eq!(r.register_resource(&a, a.source(), ResourceId(2), ResourceKind::AiSession,
        RegistrationOwnership::NativeJournalled { receipt:nonce(1) }), Err(Denied::BadReceipt));
    r.native_settle(SettleReceipt { document:a.document, resource:ResourceId(1),
        kind:ResourceKind::NativeMutation, receipt:nonce(10), outcome:NativeOutcome::Failed }).unwrap();
    let status = r.resource_status(a.document).unwrap();
    assert_eq!(status[0].outcome, Some(NativeOutcome::Failed));
    assert_eq!(status[0].binding, Binding::Settled);
    assert_eq!(r.register_resource(&a, a.source(), ResourceId(1), ResourceKind::NativeMutation,
        RegistrationOwnership::NativeJournalled { receipt:nonce(11) }), Err(Denied::DuplicateResource));
}

#[test]
fn native_destroy_permit_is_single_use_and_cancellation_cannot_race_dispatch() {
    let mut r = Registry::default();
    let a = register(&mut r, 1, EditorProtocol::HostAcknowledged);
    r.seal_checkpoint(&a, a.source(), 0).unwrap();
    let ticket = r.reserve_transition(a.document, TransitionKind::Replace).unwrap();
    let permit = r.authorize_native_destroy(&ticket).unwrap();
    assert_eq!(permit.document(), a.document);
    assert_eq!(permit.generation(), a.generation);
    assert!(permit.source() == a.source());
    assert!(matches!(r.authorize_native_destroy(&ticket), Err(Denied::StaleTransition)));
    assert_eq!(r.cancel_transition(&ticket), Err(Denied::StaleTransition));
    // A definitive native refusal returns this exact unconsumed permit; only
    // then may host cancel or retry, while the old renderer is still sealed.
    r.native_destroy_refused(permit).unwrap();
    r.cancel_transition(&ticket).unwrap();
    assert!(matches!(r.authorize_native_destroy(&ticket), Err(Denied::StaleTransition)));
    let next = r.reserve_transition(a.document, TransitionKind::Replace).unwrap();
    let permit = r.authorize_native_destroy(&next).unwrap();
    r.native_lost(destroyed(&a)).unwrap();
    // The observed destruction wins over a late native refusal.
    assert_eq!(r.native_destroy_refused(permit), Err(Denied::StaleTransition));
    let replacement = r.finish_replace(&next, &destroyed(&a), source(2), nonce(2)).unwrap();
    assert_eq!(replacement.generation, 2);
}
