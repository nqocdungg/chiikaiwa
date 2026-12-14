import { useEffect, useRef, useState } from 'react';
import { ConnectionState, Track } from 'livekit-client';
import { Button, Icon, IconButton } from '../../components/ui/controls.jsx';
import { PillMotion } from '../../components/ui/PillMotion.jsx';
import { Dialog } from '../../components/ui/Dialog.jsx';
import { LiveSessionCards } from './components/LiveSessionCards.jsx';
import { useSessionCards } from './use-session-cards.js';
import { CardTable } from './components/CardTable.jsx';
import { ConsentBanner } from './components/ConsentBanner.jsx';
import { LeaveDialog } from './components/LeaveDialog.jsx';
import { ParticipantVideo } from './components/ParticipantVideo.jsx';
import { PrivateTools } from './components/PrivateTools.jsx';
import { RoleCard } from './components/RoleCard.jsx';
import { SessionChat } from './components/SessionChat.jsx';
import { ScreenShareVideo } from './components/ScreenShareVideo.jsx';
import { ConnectionRoom } from './components/ConnectionRoom.jsx';
import { SafetyActionDialog } from '../safety/SafetyActionDialog.jsx';
import { SessionSummary } from '../session-summary/SessionSummary.jsx';
import roomLogo from '../../assets/brand/chii-logo.svg';

/** @typedef {import('../../demo/kaiwa-fixtures.js').Stage} Stage */
/** @typedef {import('../../demo/kaiwa-fixtures.js').Phase} Phase */
/** @typedef {import('../../demo/kaiwa-fixtures.js').Panel} Panel */
/** @typedef {{action: 'swap'|'skip'|'complete', incoming: boolean}|null} Consent */

/** @param {{storageKey: string}} props */
function SelectionReminder({ storageKey }) {
  const [dismissed, setDismissed] = useState(() => {
    try {
      return window.sessionStorage.getItem(storageKey) === 'shown';
    } catch {
      return false;
    }
  });
  useEffect(() => {
    try {
      window.sessionStorage.setItem(storageKey, 'shown');
    } catch {
      // The dialog can still be dismissed without session storage.
    }
  }, [storageKey]);
  const dismiss = () => setDismissed(true);
  return (
    <Dialog
      open={!dismissed}
      friendly
      align="center"
      title="Chọn bộ hội thoại"
      onClose={dismiss}
      footer={
        <Button variant="primary" onClick={dismiss}>
          Đã hiểu
        </Button>
      }
    >
      <p>
        Hai bạn chưa chọn bộ hội thoại. Phiên sẽ kết thúc khi hết thời gian chọn
        bộ.
      </p>
    </Dialog>
  );
}

/** @param {{initialStage: Stage, initialPanel: Panel|null, longContent: boolean, initialNoteError: boolean, showDemoTools: boolean, onHome: () => void, onRoomReady?: () => void, live?: ReturnType<typeof import('./use-session-room.js').useSessionRoom>, tools?: ReturnType<typeof import('./use-session-tools.js').useSessionTools>, partner?: import('../safety/safety-api.js').SafetyPartner|null, demoData?: typeof import('../../demo/kaiwa-fixtures.js'), previewShare?: {ownerKey: string, content: import('react').ReactNode}}} props */
export function KaiwaRoom({
  initialStage,
  initialPanel,
  longContent,
  initialNoteError,
  showDemoTools,
  onHome,
  onRoomReady,
  live,
  tools,
  partner: sessionPartner,
  demoData,
  previewShare,
}) {
  const { knowledge = [], scenarios = [], stages = {} } = demoData ?? {};
  const [demoStage, setStage] = useState(initialStage);
  const stage = live
    ? live.session?.status === 'reconnecting'
      ? 'reconnecting'
      : 'selecting'
    : demoStage;
  const [phase, setPhase] = useState(
    /** @type {Phase} */ (
      ['selecting', 'drawing', 'exhausted'].includes(initialStage)
        ? initialStage
        : 'practice'
    ),
  );
  const [panel, setPanel] = useState(
    /** @type {Panel|null} */ (initialNoteError ? 'note' : initialPanel),
  );
  const [note, setNote] = useState('');
  const [noteStatus, setNoteStatus] = useState(
    initialNoteError ? 'error' : 'draft',
  );
  const [saved, setSaved] = useState(/** @type {string[]} */ ([]));
  const [mic, setMic] = useState(false);
  const [camera, setCamera] = useState(false);
  const [controller, setController] = useState(true);
  const [roleIndex, setRoleIndex] = useState(0);
  const [cardIndex, setCardIndex] = useState(0);
  const [translated, setTranslated] = useState(false);
  const [consent, setConsent] = useState(/** @type {Consent} */ (null));
  const [used, setUsed] = useState(
    /** @type {number[]} */ (initialStage === 'exhausted' ? [0, 1, 2] : []),
  );
  const [outcomes, setOutcomes] = useState(
    /** @type {{title: string, result: string}[]} */ ([]),
  );
  const [leave, setLeave] = useState(false);
  const [safetyOpen, setSafetyOpen] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [chatDraft, setChatDraft] = useState('');
  const [lastRead, setLastRead] = useState('');
  const [sendingChat, setSendingChat] = useState(false);
  const sendingRef = useRef(false);
  const lastMessageId = live?.messages.at(-1)?.id ?? '';
  const media = live?.media;
  const identity = media?.room.localParticipant.identity ?? '';
  const selfMember = live?.session?.members.find(
    (member) => member.actorKey === identity,
  );
  const partner =
    sessionPartner ??
    (identity
      ? live?.session?.members.find((member) => member.actorKey !== identity)
      : undefined);
  const partnerName = live ? partner?.displayName?.trim() : 'Haru';
  const remote =
    partner && media?.room.remoteParticipants.get(partner.actorKey);
  const connected = media?.room.state === ConnectionState.Connected;
  const [enteredLiveRoom, setEnteredLiveRoom] = useState(false);
  if (
    !enteredLiveRoom &&
    identity &&
    connected &&
    live?.session?.status === 'active'
  ) {
    setEnteredLiveRoom(true);
  }
  const showPrejoin =
    !!live &&
    !enteredLiveRoom &&
    live.session?.status !== 'ended' &&
    (live.connecting ||
      !live.session ||
      live.session.status === 'preparing' ||
      !identity);
  useEffect(() => {
    if (!showPrejoin) onRoomReady?.();
  }, [onRoomReady, showPrejoin]);
  const screenShare = live?.screenShare;
  const shareAction = screenShare?.action;
  const shareVideo = screenShare?.video;
  const shareOwner = shareVideo?.ownerKey ?? previewShare?.ownerKey;
  const shareOwnerName = live?.session?.members.find(
    (member) => member.actorKey === shareOwner,
  )?.displayName;
  const shareTitle =
    shareOwner === identity
      ? 'Bạn đang chia sẻ'
      : `${shareOwnerName?.trim() || 'Người kia'} đang chia sẻ`;
  const actualMic = live
    ? !!media?.room.localParticipant.isMicrophoneEnabled
    : mic;
  const actualCamera = live
    ? !!media?.room.localParticipant.isCameraEnabled
    : camera;
  const triggerRefs = useRef(
    /** @type {Record<string, HTMLButtonElement|null>} */ ({}),
  );
  const scenario = scenarios[cardIndex];
  const paused =
    live?.session?.status !== 'ended' &&
    (stage === 'reconnecting' || (!!live && !connected));
  const cardSession =
    !showPrejoin && !demoData ? (live?.session ?? null) : null;
  const cards = useSessionCards(cardSession, live?.refresh);
  const cardActionsPaused =
    paused || !remote || !!live?.error || !!live?.leaving;
  const isController = live
    ? !!identity && live.session?.controllerKey === identity
    : controller;
  const contentPhase =
    live && !demoData
      ? live.session?.currentCard
        ? 'practice'
        : live.session?.deckVersionId
          ? 'drawing'
          : 'selecting'
      : stage === 'exhausted'
        ? 'exhausted'
        : phase;
  const active = contentPhase === 'practice' && !paused && stage !== 'ended';
  const selectionSeconds = Math.ceil(
    (live?.session?.selectionRemainingMs ?? 0) / 1000,
  );
  const firstDrawRemainingMs = live?.session?.firstDrawRemainingMs;
  const showCardControls =
    contentPhase === 'selecting' ||
    (contentPhase === 'drawing' &&
      (!cardSession ||
        cardSession.slots?.some((slot) => slot.status === 'faceDown')));
  const scenarioActionsDisabled = cardSession
    ? cardActionsPaused ||
      cards.pending ||
      cardSession.status !== 'active' ||
      !!cardSession.pendingAction
    : paused || !!consent;

  /** @param {'swap'|'skip'|'complete'} action */
  function proposeCardAction(action) {
    if (cardSession) {
      const cardId = cardSession.currentCard?.id;
      if (cardId) {
        const kinds = {
          swap: 'swapRoles',
          skip: 'skip',
          complete: 'completeAndNext',
        };
        void cards.command('actions', { kind: kinds[action], cardId });
      }
    } else {
      setConsent({ action, incoming: false });
    }
  }
  /** @param {Stage} next */
  function changeStage(next) {
    if (
      next === 'selecting' ||
      next === 'drawing' ||
      next === 'practice' ||
      next === 'exhausted'
    )
      setPhase(next);
    if (next !== 'sharing') setConsent(null);
    setStage(next);
    setFeedback('');
  }
  /** Card progression does not stop an ongoing screen share.
   * @param {Phase} next */
  function advancePhase(next) {
    setPhase(next);
    if (stage !== 'sharing') setStage(next);
    setConsent(null);
    setFeedback('');
  }
  /** @param {Panel} next */
  function togglePanel(next) {
    if (next === 'chat' || panel === 'chat') setLastRead(lastMessageId);
    setPanel(panel === next ? null : next);
  }
  function closePanel() {
    if (panel === 'chat') setLastRead(lastMessageId);
    if (panel) triggerRefs.current[panel]?.focus();
    setPanel(null);
  }
  /** @param {string} id */
  function toggleSaved(id) {
    setSaved(
      saved.includes(id) ? saved.filter((item) => item !== id) : [...saved, id],
    );
  }
  /** @param {boolean} accepted */
  function respond(accepted) {
    if (!consent) return;
    if (accepted && consent.action === 'swap') {
      setRoleIndex(roleIndex === 0 ? 1 : 0);
      setFeedback('Đã đồng ý đổi vai · mẫu');
    } else if (accepted) {
      const nextUsed = used.includes(cardIndex) ? used : [...used, cardIndex];
      setUsed(nextUsed);
      setOutcomes([
        ...outcomes,
        {
          title: scenario.vietnameseTitle,
          result: consent.action === 'skip' ? 'Đã bỏ qua' : 'Đã hoàn thành',
        },
      ]);
      setTranslated(false);
      advancePhase(
        nextUsed.length === scenarios.length ? 'exhausted' : 'drawing',
      );
    } else setFeedback('Đã từ chối. Giữ nguyên tình huống và vai.');
    setConsent(null);
  }
  function endSession() {
    setLeave(false);
    changeStage('ended');
  }
  const toolButtons = (
    <div className="ck-tools ck-motion-group" aria-label="Công cụ riêng">
      <PillMotion />
      {
        /** @type {[Panel,string,string][]} */ ([
          ['hints', 'Kiến thức', 'book'],
          ['note', 'Ghi chú', 'note'],
          ['chat', 'Chat', 'chat'],
        ]).map(([key, label, icon]) => (
          <Button
            variant="ghost"
            size="compact"
            className={`ck-room-tool ${panel === key ? 'ck-room-tool--active' : ''}`}
            buttonRef={(element) => {
              triggerRefs.current[key] = element;
            }}
            key={key}
            aria-label={
              key === 'chat' &&
              live &&
              panel !== 'chat' &&
              lastMessageId !== lastRead
                ? `${label} · tin mới`
                : label
            }
            aria-pressed={panel === key}
            aria-controls={panel === key ? 'ck-private-panel' : undefined}
            onClick={() => togglePanel(key)}
          >
            <Icon name={icon} />
            <span className="ck-room-tool-label">{label}</span>
            {key === 'chat' &&
              live &&
              panel !== 'chat' &&
              lastMessageId !== lastRead && (
                <span className="ck-chat-unread" aria-hidden="true">
                  Mới
                </span>
              )}
          </Button>
        ))
      }
    </div>
  );
  const deviceControls = (
    <div className="ck-device-controls" aria-label="Thiết bị của bạn">
      <Button
        variant="secondary"
        size="compact"
        leadingIcon={<Icon name={actualMic ? 'mic' : 'micOff'} />}
        loading={media?.pendingDevices.has('microphone')}
        aria-label="Micro"
        aria-pressed={actualMic}
        disabled={
          !!live && (!connected || media?.pendingDevices.has('microphone'))
        }
        onClick={() => {
          if (live) {
            void media?.setDevice('microphone', !actualMic);
            return;
          }
          setMic(!mic);
        }}
      />
      <Button
        variant="secondary"
        size="compact"
        leadingIcon={<Icon name={actualCamera ? 'camera' : 'cameraOff'} />}
        loading={media?.pendingDevices.has('camera')}
        aria-label="Camera"
        aria-pressed={actualCamera}
        disabled={!!live && (!connected || media?.pendingDevices.has('camera'))}
        onClick={() => {
          if (live) {
            void media?.setDevice('camera', !actualCamera);
            return;
          }
          setCamera(!camera);
        }}
      />
      <Button
        variant="secondary"
        size="compact"
        leadingIcon={<Icon name="screen" />}
        aria-label={
          shareAction === 'stop'
            ? 'Dừng chia sẻ'
            : shareAction === 'retry-release'
              ? 'Thử trả quyền'
              : 'Chia sẻ màn hình'
        }
        disabled={paused || (live ? !shareAction : stage === 'sharing')}
        onClick={() => {
          if (!live) {
            setFeedback('Chia sẻ màn hình chưa kết nối trong bản xem thử.');
          } else if (
            shareAction === 'stop' ||
            shareAction === 'retry-release'
          ) {
            void live.stopScreen();
          } else if (shareAction === 'claim') {
            void live.claimScreen();
          }
        }}
      />
    </div>
  );
  if (live && showPrejoin) {
    return (
      <ConnectionRoom live={live} onHome={onHome} partnerName={partnerName} />
    );
  }
  return (
    <>
      {showDemoTools && (
        <div className="ck-demo-bar">
          <span>DEMO · Dữ liệu mẫu</span>
          <label>
            Trạng thái{' '}
            <select
              value={stage}
              onChange={(event) =>
                changeStage(/** @type {Stage} */ (event.target.value))
              }
            >
              {Object.entries(stages).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          {stage !== 'ended' && (
            <>
              <button type="button" onClick={() => setController(!controller)}>
                Quyền: {controller ? 'Bạn' : 'Haru'}
              </button>
              <button
                type="button"
                disabled={!active || !!consent}
                onClick={() => setConsent({ action: 'swap', incoming: true })}
              >
                Nhận đề nghị
              </button>
              {consent && !consent.incoming && (
                <>
                  <button type="button" onClick={() => respond(true)}>
                    Haru đồng ý
                  </button>
                  <button type="button" onClick={() => respond(false)}>
                    Haru từ chối
                  </button>
                </>
              )}
            </>
          )}
        </div>
      )}
      <header className="ck-room-header">
        <button
          type="button"
          className="ck-room-logo"
          aria-label="Về trang chính"
          onClick={() => (stage === 'ended' ? onHome() : setLeave(true))}
        >
          <img src={roomLogo} alt="" width="42" height="46" />
        </button>
        <div className="ck-room-heading">
          <h1>{stage === 'ended' ? 'Tổng kết phiên' : 'Phòng Kaiwa'}</h1>
          <span className={`ck-status ${paused ? 'ck-status--warning' : ''}`}>
            {stage === 'ended'
              ? 'Đã kết thúc'
              : paused
                ? 'Đang phục hồi'
                : live
                  ? `Đã kết nối ${Number(connected) + Number(!!remote)}/2`
                  : 'Đã kết nối 2/2'}
          </span>
        </div>
        <div className="ck-room-meta">
          <span>Thời lượng</span>
          <span className="ck-time">
            <Icon name="clock" size={16} />
            {live
              ? `${Math.floor((live.session?.activeDurationMs ?? 0) / 60000)}:${String(Math.floor((live.session?.activeDurationMs ?? 0) / 1000) % 60).padStart(2, '0')}`
              : phase === 'selecting'
                ? '01:00'
                : '08:24'}
          </span>
        </div>
        {stage !== 'ended' && (
          <div className="ck-room-actions">
            {toolButtons}
            {live?.session && partner ? (
              <Button
                variant="ghost"
                size="compact"
                leadingIcon={<Icon name="shield" size={18} />}
                aria-label="Báo cáo / Chặn"
                onClick={() => setSafetyOpen(true)}
              >
                <span className="ck-room-tool-label">Báo cáo / Chặn</span>
              </Button>
            ) : null}
          </div>
        )}
      </header>
      {stage === 'ended' ? (
        <SessionSummary
          phase={phase}
          scenarioTitle={scenario.vietnameseTitle}
          outcomes={outcomes}
          note={note}
          noteStatus={noteStatus}
          saved={saved}
          knowledge={knowledge}
          onHome={onHome}
        />
      ) : (
        <>
          {(screenShare?.error || screenShare?.status) && (
            <div
              className={`ck-share-notice${screenShare.error ? ' ck-share-notice--error' : ''}`}
              role="status"
            >
              <Icon name="screen" size={18} />
              <span>{screenShare.error || screenShare.status}</span>
            </div>
          )}
          {paused && (
            <div className="ck-recovery" role="status">
              <Icon name="clock" size={17} />
              <span>
                {live
                  ? `Đang chờ phục hồi kết nối${live.session?.reconnectUntil ? ` · Hạn ${new Date(live.session.reconnectUntil).toLocaleTimeString('vi-VN')}` : ''}. Thao tác chung tạm dừng.`
                  : 'Chờ Haru kết nối lại · Còn 04:32 (mẫu). Thao tác chung tạm dừng.'}
              </span>
            </div>
          )}
          <main
            className={`ck-workspace ${panel ? '' : 'ck-workspace--wide'}`}
            aria-label="Phòng luyện hội thoại"
          >
            <aside
              className="ck-participants ck-scroll-region"
              aria-label="Hai người luyện"
            >
              <ParticipantVideo
                name={partnerName || 'Người kia'}
                self={false}
                camera={live ? !!remote?.isCameraEnabled : false}
                paused={
                  live
                    ? connected && !remote && stage === 'reconnecting'
                    : paused
                }
                videoTrack={
                  remote?.getTrackPublication(Track.Source.Camera)?.videoTrack
                }
                audioTrack={
                  remote?.getTrackPublication(Track.Source.Microphone)
                    ?.audioTrack
                }
                microphone={!!remote?.isMicrophoneEnabled}
                speaking={remote?.isSpeaking}
              />
              <ParticipantVideo
                name={live ? (selfMember?.displayName ?? 'Bạn') : 'Minh Anh'}
                self
                camera={actualCamera}
                paused={!!live && !connected}
                videoTrack={
                  media?.room.localParticipant.getTrackPublication(
                    Track.Source.Camera,
                  )?.videoTrack
                }
                microphone={actualMic}
                speaking={media?.room.localParticipant.isSpeaking}
              />
            </aside>
            <section
              className={`ck-scenario ck-scenario--${contentPhase}`}
              aria-label="Thẻ tình huống"
            >
              {contentPhase === 'practice' ? (
                <div
                  className="ck-scenario-header ck-practice-actions"
                  role="group"
                  aria-label="Thao tác tình huống"
                >
                  <Button
                    size="compact"
                    disabled={scenarioActionsDisabled}
                    onClick={() => proposeCardAction('swap')}
                  >
                    Đề nghị đổi vai
                  </Button>
                  <Button
                    size="compact"
                    disabled={scenarioActionsDisabled}
                    onClick={() => proposeCardAction('skip')}
                  >
                    Bỏ qua tình huống
                  </Button>
                  <Button
                    size="compact"
                    variant="primary"
                    disabled={scenarioActionsDisabled}
                    onClick={() => proposeCardAction('complete')}
                  >
                    Hoàn thành và tiếp tục
                  </Button>
                </div>
              ) : (
                showCardControls && (
                  <div className="ck-scenario-header">
                    <div className="ck-section-heading">
                      {contentPhase === 'selecting' ? (
                        <>
                          <h2>Chọn bộ hội thoại</h2>
                          <p>Chọn một bộ phù hợp với trình độ của hai bạn.</p>
                        </>
                      ) : (
                        <>
                          <h2>Chọn một câu chuyện.</h2>
                          <p>
                            {live
                              ? 'Bộ hội thoại đã chọn'
                              : 'Một buổi hẹn cà phê'}
                          </p>
                        </>
                      )}
                    </div>
                    <div className="ck-scenario-controls">
                      {!isController && (!live || cardSession) && (
                        <Button
                          size="compact"
                          disabled={
                            live
                              ? cardActionsPaused ||
                                cards.pending ||
                                cardSession?.status !== 'active'
                              : paused
                          }
                          onClick={() => {
                            if (live) void cards.command('control/claim');
                            else setController(true);
                          }}
                        >
                          Lấy quyền điều khiển
                        </Button>
                      )}
                      <div className="ck-scenario-toolbar">
                        <span>
                          <Icon name="cards" size={16} />
                          {isController
                            ? 'Bạn đang điều khiển'
                            : `${partnerName || 'Người kia'} đang điều khiển`}
                        </span>
                        {contentPhase === 'selecting' && (
                          <span className="ck-level">
                            {live
                              ? `Còn ${Math.floor(selectionSeconds / 60)}:${String(selectionSeconds % 60).padStart(2, '0')} chọn bộ`
                              : phase === 'selecting'
                                ? 'Chọn trong 15 phút'
                                : 'N4 · Đời sống'}
                          </span>
                        )}
                        {contentPhase === 'drawing' &&
                          firstDrawRemainingMs !== undefined && (
                            <span className="ck-level">
                              Còn {Math.ceil(firstDrawRemainingMs / 1000)} giây
                              bốc lá đầu
                            </span>
                          )}
                      </div>
                    </div>
                  </div>
                )
              )}
              {consent && (
                <ConsentBanner
                  consent={consent}
                  scenarioTitle={scenario.vietnameseTitle}
                  onRespond={respond}
                  onCancel={() => setConsent(null)}
                />
              )}
              <div
                className="ck-scenario-scroll ck-scroll-region"
                tabIndex={0}
                aria-label="Nội dung tình huống"
              >
                {(shareVideo || previewShare) && (
                  <ScreenShareVideo
                    title={shareTitle}
                    track={shareVideo?.track}
                  >
                    {previewShare?.content}
                  </ScreenShareVideo>
                )}
                {stage === 'sharing' && (
                  <div className="ck-sharing">
                    <Icon name="screen" size={30} />
                    <strong>Haru đang chia sẻ · mẫu</strong>
                    <span>Nội dung chia sẻ màn hình</span>
                  </div>
                )}
                {live && !demoData ? (
                  <LiveSessionCards
                    session={cardSession}
                    cards={cards}
                    identity={identity}
                    paused={cardActionsPaused}
                  />
                ) : contentPhase === 'selecting' ? (
                  <p className="ck-muted">
                    Vào phòng thật để xem bộ hội thoại đã xuất bản.
                  </p>
                ) : contentPhase === 'drawing' ? (
                  <CardTable
                    count={scenarios.length}
                    used={used}
                    animateDeal={used.length === 0}
                    disabled={paused || !controller}
                    onDraw={(index) => {
                      setCardIndex(index);
                      setRoleIndex(0);
                      setTranslated(false);
                      advancePhase('practice');
                    }}
                  />
                ) : contentPhase === 'exhausted' ? (
                  <div className="ck-empty">
                    <Icon name="check" size={38} />
                    <h2>Đã đi hết bộ tình huống.</h2>
                    <p>
                      Hai bạn vẫn có thể trò chuyện hoặc rời phòng để xem tổng
                      kết.
                    </p>
                  </div>
                ) : (
                  <RoleCard
                    scenario={scenario}
                    roleIndex={roleIndex}
                    translated={translated}
                    onTranslate={() => setTranslated(!translated)}
                    longContent={longContent}
                  />
                )}
              </div>
            </section>
            {panel && (
              <PrivateTools
                panel={panel}
                contentPhase={contentPhase}
                hints={tools?.hints}
                knowledge={tools?.knowledge ?? knowledge}
                saved={saved}
                note={tools?.note ?? note}
                noteStatus={tools?.noteStatus ?? noteStatus}
                noteError={tools?.noteError}
                noteDemo={!tools}
                hintsPending={tools?.hintsPending}
                hintsError={tools?.hintsError}
                personalPending={tools?.personalPending}
                personalError={tools?.personalError}
                knowledgePending={tools?.knowledgePending}
                knowledgeErrors={tools?.knowledgeErrors}
                onClose={closePanel}
                onToggleSaved={(id) => {
                  if (tools) {
                    void tools.toggleKnowledge(id);
                    return;
                  }
                  toggleSaved(id);
                }}
                onNoteChange={(value) => {
                  if (tools) {
                    tools.setNote(value);
                    return;
                  }
                  setNote(value);
                  setNoteStatus('draft');
                }}
                onNoteSave={() => {
                  if (tools) {
                    void tools.saveNote();
                    return;
                  }
                  setNoteStatus('saved');
                }}
                onRetryHints={tools?.reloadHints}
                onRetryPersonal={() => {
                  void tools?.reloadPersonal();
                }}
                onResolveNoteConflict={() => {
                  void tools?.resolveNoteConflict();
                }}
                liveContent={
                  live && panel === 'chat' ? (
                    <SessionChat
                      messages={live.messages}
                      members={live.session?.members ?? []}
                      identity={identity}
                      connected={connected}
                      draft={chatDraft}
                      onDraft={setChatDraft}
                      sending={sendingChat}
                      onSend={async (text) => {
                        if (sendingRef.current) return;
                        if (!media) throw new Error('Chưa kết nối chat.');
                        sendingRef.current = true;
                        setSendingChat(true);
                        try {
                          await media.send(text);
                          setChatDraft((current) =>
                            current === text ? '' : current,
                          );
                        } finally {
                          sendingRef.current = false;
                          setSendingChat(false);
                        }
                      }}
                    />
                  ) : undefined
                }
              />
            )}
          </main>
          {live && (
            <div
              className="ck-room-notices ck-scroll-region"
              aria-live="polite"
            >
              {[
                live.error,
                live.mediaError,
                ...(media?.deviceErrors.values() ?? []),
              ]
                .filter(Boolean)
                .map((message, index) => (
                  <p className="ck-error" key={index}>
                    {message}
                  </p>
                ))}
              {!connected && (
                <Button
                  disabled={live.connecting || live.leaving}
                  onClick={() => {
                    void live.connect();
                  }}
                >
                  Thử lại kết nối
                </Button>
              )}
              {media && !media.room.canPlaybackAudio && (
                <Button
                  onClick={() => {
                    void media.room
                      .startAudio()
                      .catch(() =>
                        setFeedback('Chưa phát được âm thanh. Hãy thử lại.'),
                      );
                  }}
                >
                  Bật âm thanh cuộc gọi
                </Button>
              )}
            </div>
          )}
          <footer className="ck-call-footer" aria-label="Điều khiển cuộc gọi">
            <span className="ck-private-caption">
              <Icon name="lock" size={14} />
              Không ghi âm / ghi hình
            </span>
            {deviceControls}
            <Button
              variant="danger"
              size="compact"
              leadingIcon={<Icon name="exit" size={17} />}
              onClick={() => setLeave(true)}
            >
              Rời phòng
            </Button>
          </footer>
        </>
      )}
      {feedback && (
        <div className="ck-feedback" role="status">
          <span>{feedback}</span>
          <IconButton
            name="close"
            label="Đóng thông báo"
            onClick={() => setFeedback('')}
          />
        </div>
      )}
      {safetyOpen && live?.session && partner ? (
        <SafetyActionDialog
          open={safetyOpen}
          onClose={() => setSafetyOpen(false)}
          sessionId={live.session.id}
          partner={partner}
          inActiveSession
          leaving={live.leaving}
          isGuest={identity.toLowerCase().startsWith('guest:')}
          onLeaveRoom={() => {
            setSafetyOpen(false);
            setLeave(true);
          }}
          onReported={() => {
            setFeedback(
              'Báo cáo đã được tiếp nhận. Thao tác này không tự chặn đối tác.',
            );
          }}
          onBlocked={() => {
            setSafetyOpen(false);
            setFeedback('Đã chặn đối tác. Đang đồng bộ trạng thái phiên…');
            live.refresh();
          }}
        />
      ) : null}
      {leave && (
        <LeaveDialog
          onCancel={() => setLeave(false)}
          onConfirm={
            live
              ? () => {
                  void live.leave();
                }
              : endSession
          }
          pending={live?.leaving}
          hasPendingNote={Boolean(tools?.getPendingNote())}
          partnerName={partnerName}
        />
      )}
      {live?.session?.selectionReminderDue &&
        !paused &&
        !leave &&
        !safetyOpen && (
          <SelectionReminder
            storageKey={`chiikaiwa.selection-reminder.${live.session.id}.${identity}`}
          />
        )}
    </>
  );
}
