import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router';
import chiikawaFace from '../../assets/mascots/flashcard-chiikawa-face.webp';
import hachiwareFace from '../../assets/mascots/hachiware-face.webp';
import { chiikawa } from '../../assets/mascots/mascots.js';
import matchingSearchMascot from '../../assets/mascots/matching-search-mascot.png';
import matchingWaitingMascot from '../../assets/mascots/matching-waiting-mascot.png';
import { Mascot } from '../../components/Mascot.jsx';
import { Button, Icon } from '../../components/ui/controls.jsx';
import { Countdown } from '../../components/ui/Countdown.jsx';
import { Select } from '../../components/ui/forms.jsx';
import {
  PracticeAside,
  PracticeHero,
  PracticePending,
} from '../../components/ui/PracticeIntro.jsx';
import { Avatar, Badge } from '../../components/ui/surfaces.jsx';
import { getCatalogLabel } from './matching-api.js';
import './matching.css';
import { useMatchingFlow } from './use-matching-flow.js';

const COUNTDOWN_SEGMENTS = 30;
const RING_RADIUS = 38;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;
const searchMascot = {
  src: matchingSearchMascot,
  stillSrc: matchingSearchMascot,
};
const waitingMascot = {
  src: matchingWaitingMascot,
  stillSrc: matchingWaitingMascot,
};

/**
 * 88x88 countdown per Figma `SegmentedCountdown` (31-8195) and waiting ring (11-5422).
 * Computes remaining time from server-derived expiresAt/serverTime without
 * treating the browser timer as an authorization decision.
 *
 * @param {{
 *   expiresAt: string,
 *   serverTime?: string,
 *   totalSeconds?: number,
 *   variant?: 'segmented' | 'ring',
 *   onExpire?: () => void,
 * }} props
 */
function SegmentedCountdown({
  expiresAt,
  serverTime,
  totalSeconds = 30,
  variant = 'segmented',
  onExpire,
}) {
  const [remaining, setRemaining] = useState(
    /** @type {number | null} */ (null),
  );
  const notifiedExpiryRef = useRef('');

  useEffect(() => {
    const expiry = Date.parse(expiresAt);
    const parsedServerTime = serverTime ? Date.parse(serverTime) : Number.NaN;
    const offset = Number.isFinite(parsedServerTime)
      ? parsedServerTime - Date.now()
      : 0;
    const tick = () => {
      const next = Number.isFinite(expiry)
        ? Math.min(
            totalSeconds,
            Math.max(0, Math.ceil((expiry - (Date.now() + offset)) / 1000)),
          )
        : 0;
      setRemaining(next);
    };
    const firstTick = globalThis.setTimeout(tick, 0);
    const timer = globalThis.setInterval(tick, 1000);
    return () => {
      globalThis.clearTimeout(firstTick);
      globalThis.clearInterval(timer);
    };
  }, [expiresAt, serverTime, totalSeconds]);

  useEffect(() => {
    if (
      remaining !== null &&
      remaining === 0 &&
      onExpire &&
      notifiedExpiryRef.current !== expiresAt
    ) {
      notifiedExpiryRef.current = expiresAt;
      onExpire();
    }
  }, [expiresAt, onExpire, remaining]);

  const activeSegments =
    remaining === null
      ? COUNTDOWN_SEGMENTS
      : Math.ceil((remaining / totalSeconds) * COUNTDOWN_SEGMENTS);
  const ratio =
    remaining === null ? 1 : Math.max(0, Math.min(1, remaining / totalSeconds));
  const dashOffset = RING_CIRCUMFERENCE * (1 - ratio);
  const displayValue =
    remaining === null ? '--' : String(remaining).padStart(2, '0');
  const accessibleLabel =
    remaining === null
      ? 'Đang tính thời gian còn lại'
      : `Còn ${remaining} giây để xác nhận`;

  return (
    <div
      className={
        variant === 'ring'
          ? 'ck-match-segmented-countdown ck-match-segmented-countdown--ring'
          : 'ck-match-segmented-countdown'
      }
      role="timer"
      aria-label={accessibleLabel}
    >
      <svg
        className="ck-match-segmented-countdown__ring"
        width="88"
        height="88"
        viewBox="0 0 88 88"
        aria-hidden="true"
      >
        {variant === 'ring' ? (
          <>
            <circle
              cx="44"
              cy="44"
              r={RING_RADIUS}
              fill="none"
              strokeWidth="4.5"
              className="ck-match-segmented-countdown__track"
            />
            <circle
              cx="44"
              cy="44"
              r={RING_RADIUS}
              fill="none"
              strokeWidth="4.5"
              strokeLinecap="round"
              strokeDasharray={RING_CIRCUMFERENCE}
              strokeDashoffset={dashOffset}
              transform="rotate(-90 44 44)"
              className="ck-match-segmented-countdown__arc"
            />
          </>
        ) : (
          Array.from({ length: COUNTDOWN_SEGMENTS }, (_, index) => {
            const angleDeg = index * (360 / COUNTDOWN_SEGMENTS);
            const isActive = index < activeSegments;
            return (
              <line
                key={index}
                x1="44"
                y1="6.5"
                x2="44"
                y2="14"
                strokeWidth="2.6"
                strokeLinecap="round"
                transform={`rotate(${angleDeg} 44 44)`}
                className={
                  isActive
                    ? 'ck-match-segmented-countdown__seg--active'
                    : 'ck-match-segmented-countdown__seg'
                }
              />
            );
          })
        )}
      </svg>
      <span className="ck-match-segmented-countdown__value" aria-hidden="true">
        <strong>{displayValue}</strong>
        <small>giây</small>
      </span>
    </div>
  );
}

/** @param {number} ms */
function formatElapsed(ms) {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

/** @param {{ notice: import('./use-matching-flow.js').MatchNotice | null }} props */
function MatchNoticeBanner({ notice }) {
  if (!notice) return null;
  const tone = notice.tone ?? 'info';
  return (
    <div
      className={`ck-match-notice ck-match-notice--${tone}`}
      role={tone === 'error' ? 'alert' : 'status'}
    >
      <span>{notice.message}</span>
      {notice.retry ? (
        <Button variant="secondary" size="compact" onClick={notice.retry}>
          Thử lại
        </Button>
      ) : null}
    </div>
  );
}

/**
 * Optional, non-blocking device check per SC-05 & Figma `29-6405`.
 * Never requests media permission on mount and never blocks searching.
 */
function OptionalDeviceCheck() {
  const [status, setStatus] = useState(
    /** @type {'idle' | 'checking' | 'ready' | 'denied' | 'unavailable'} */ (
      'idle'
    ),
  );
  const [detail, setDetail] = useState('');
  const streamRef = useRef(/** @type {MediaStream | null} */ (null));

  const stopTracks = () => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
  };

  useEffect(() => stopTracks, []);

  async function runCheck() {
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function'
    ) {
      setStatus('unavailable');
      setDetail(
        'Trình duyệt hiện không hỗ trợ kiểm tra thiết bị. Bạn vẫn có thể tìm bạn và vào phòng bằng chat.',
      );
      return;
    }
    setStatus('checking');
    setDetail('');
    stopTracks();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: false,
      });
      streamRef.current = stream;
      stopTracks();
      setStatus('ready');
      setDetail(
        'Micro đã sẵn sàng. Bạn có thể bật hoặc tắt chủ động khi vào phòng.',
      );
    } catch (err) {
      const name = err instanceof Error ? err.name : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        setStatus('denied');
        setDetail(
          'Quyền micro đang bị từ chối trong trình duyệt. Bạn vẫn có thể tìm bạn và tham gia phòng bình thường.',
        );
      } else {
        setStatus('unavailable');
        setDetail(
          'Không tìm thấy micro khả dụng. Bạn vẫn có thể tiếp tục tìm bạn và dùng chat trong phòng.',
        );
      }
    }
  }

  return (
    <div className="ck-match-device-box">
      <div className="ck-match-device-box__row">
        <div className="ck-match-device-box__lead">
          <Icon name="mic" size={16} />
          <span>Micro không tự bật khi tìm bạn.</span>
        </div>
        <Button
          variant="secondary"
          size="compact"
          loading={status === 'checking'}
          onClick={() => void runCheck()}
        >
          {status === 'ready' ? 'Kiểm tra lại micro' : 'Kiểm tra micro'}
        </Button>
      </div>
      {detail ? (
        <p className="ck-match-device-box__status" role="status">
          {detail}
        </p>
      ) : null}
    </div>
  );
}

/** @param {{ flow: ReturnType<typeof useMatchingFlow> }} props */
function CriteriaView({ flow }) {
  const location = useLocation();
  const [filtersOpen, setFiltersOpen] = useState(false);
  const profile = flow.user?.profile;
  const goalLabel = getCatalogLabel(flow.catalogs.goals, profile?.goal);
  const langLabel = getCatalogLabel(
    flow.catalogs.languages,
    profile?.nativeLanguageCode,
  );
  const interestLabels = Array.isArray(profile?.interests)
    ? profile.interests
        .map((code) => getCatalogLabel(flow.catalogs.interests, code))
        .filter(Boolean)
    : [];

  const activeFilterParts = [
    flow.form.countryCode
      ? getCatalogLabel(flow.catalogs.countries, flow.form.countryCode)
      : '',
    flow.form.ageGroup
      ? getCatalogLabel(flow.catalogs.ageGroups, flow.form.ageGroup)
      : '',
    flow.form.gender
      ? getCatalogLabel(flow.catalogs.genders, flow.form.gender)
      : '',
  ].filter(Boolean);
  const filterSummary =
    activeFilterParts.length > 0
      ? activeFilterParts.join(' · ')
      : 'Không giới hạn';

  const isSubmitting = flow.pendingAction === 'create-search';
  const canSubmit = Boolean(flow.form.level && flow.form.desiredMinutes);

  return (
    <div className="ck-match-entry">
      <PracticeHero />
      <div className="ck-match-entry__grid">
        <div className="ck-match-entry__left">
          <nav
            className="ck-match-entry__tabs"
            aria-label="Cách bắt đầu luyện nói"
          >
            <span aria-current="page">Tìm bạn tự động</span>
            <Link
              to="/invitation?mode=join"
              state={{ invitationBackground: location }}
            >
              Dùng mã mời
            </Link>
          </nav>
          <section
            className="ck-match-criteria"
            aria-labelledby="match-criteria-heading"
          >
            <header className="ck-match-criteria__header">
              <div>
                <p>GHÉP CẶP TỰ ĐỘNG</p>
                <h2 id="match-criteria-heading" tabIndex={-1}>
                  Thiết lập lượt tìm bạn
                </h2>
              </div>
            </header>
            {flow.phase === 'ended' && flow.endedReason === 'expired' && (
              <div role="status">
                <h3>Yêu cầu ghép đã hết hạn</h3>
                <p>
                  Chưa đủ hai xác nhận trong 30 giây. Bạn có thể tìm lại với các
                  tiêu chí này.
                </p>
              </div>
            )}
            <form
              id="match-criteria-form"
              className="ck-match-criteria-form"
              noValidate
              onSubmit={(event) => {
                event.preventDefault();
                void flow.startSearch();
              }}
            >
              <fieldset className="ck-match-fieldset">
                <legend>
                  Trình độ hiện tại <span aria-hidden="true">*</span>
                </legend>
                <div
                  className="ck-match-radio-grid ck-match-radio-grid--levels"
                  role="radiogroup"
                  aria-label="Trình độ hiện tại"
                >
                  {flow.catalogs.levels.map((item) => {
                    const selected = flow.form.level === item.code;
                    return (
                      <label
                        key={item.code}
                        className={`ck-match-radio-pill ${selected ? 'ck-match-radio-pill--selected' : ''}`}
                      >
                        <input
                          type="radio"
                          name="match-level"
                          value={item.code}
                          checked={selected}
                          onChange={() => flow.updateForm({ level: item.code })}
                        />
                        <span>{item.label}</span>
                      </label>
                    );
                  })}
                </div>
                {flow.fieldErrors.level ? (
                  <p className="ck-field__message ck-field__message--error mt-2">
                    {flow.fieldErrors.level}
                  </p>
                ) : null}
              </fieldset>

              <label className="ck-match-checkbox">
                <input
                  type="checkbox"
                  checked={flow.form.allowAdjacent}
                  onChange={(event) =>
                    flow.updateForm({ allowAdjacent: event.target.checked })
                  }
                />
                <span className="ck-match-checkbox__text">
                  <strong>Cho phép chênh 1 cấp</strong>
                  <small>Chỉ ghép cấp liền kề khi cả hai bên cùng bật.</small>
                </span>
              </label>

              <fieldset className="ck-match-fieldset">
                <legend>
                  Thời lượng mong muốn <span aria-hidden="true">*</span>
                </legend>
                <div
                  className="ck-match-radio-grid ck-match-radio-grid--durations"
                  role="radiogroup"
                  aria-label="Thời lượng mong muốn"
                >
                  {flow.catalogs.durations.map((item) => {
                    const selected =
                      Number(flow.form.desiredMinutes) === item.code;
                    return (
                      <label
                        key={item.code}
                        className={`ck-match-radio-pill ${selected ? 'ck-match-radio-pill--selected' : ''}`}
                      >
                        <input
                          type="radio"
                          name="match-duration"
                          value={String(item.code)}
                          checked={selected}
                          onChange={() =>
                            flow.updateForm({ desiredMinutes: item.code })
                          }
                        />
                        <span>{item.label}</span>
                      </label>
                    );
                  })}
                </div>
                {flow.fieldErrors.desiredMinutes ? (
                  <p className="ck-field__message ck-field__message--error mt-2">
                    {flow.fieldErrors.desiredMinutes}
                  </p>
                ) : null}
              </fieldset>

              <div className="ck-match-filters-box">
                <button
                  type="button"
                  className="ck-match-filters-toggle"
                  aria-expanded={filtersOpen}
                  onClick={() => setFiltersOpen((open) => !open)}
                >
                  <span className="ck-match-filters-toggle__label">
                    Tùy chọn tìm bạn
                  </span>
                  <span className="ck-match-filters-toggle__right">
                    <span className="ck-match-filters-toggle__summary">
                      {filterSummary}
                    </span>
                    <svg
                      className={`ck-match-chevron ${filtersOpen ? 'ck-match-chevron--open' : ''}`}
                      width="16"
                      height="16"
                      viewBox="0 0 16 16"
                      fill="none"
                      aria-hidden="true"
                    >
                      <path
                        d="M4 6l4 4 4-4"
                        stroke="currentColor"
                        strokeWidth="1.8"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  </span>
                </button>

                {filtersOpen ? (
                  <div className="ck-match-filters-panel">
                    <p className="ck-match-section__note">
                      Để trống là không giới hạn.
                    </p>
                    <div className="ck-match-filters-grid">
                      <Select
                        id="match-country"
                        label="Quốc gia đang sinh sống"
                        value={flow.form.countryCode}
                        onChange={(event) =>
                          flow.updateForm({ countryCode: event.target.value })
                        }
                      >
                        <option value="">Không giới hạn</option>
                        {flow.catalogs.countries.map((item) => (
                          <option key={item.code} value={item.code}>
                            {item.label}
                          </option>
                        ))}
                      </Select>

                      <Select
                        id="match-age-group"
                        label="Nhóm tuổi"
                        value={flow.form.ageGroup}
                        onChange={(event) =>
                          flow.updateForm({ ageGroup: event.target.value })
                        }
                      >
                        <option value="">Không giới hạn</option>
                        {flow.catalogs.ageGroups.map((item) => (
                          <option key={item.code} value={item.code}>
                            {item.label}
                          </option>
                        ))}
                      </Select>

                      <Select
                        id="match-gender"
                        label="Giới tính"
                        value={flow.form.gender}
                        onChange={(event) =>
                          flow.updateForm({ gender: event.target.value })
                        }
                      >
                        <option value="">Không giới hạn</option>
                        {flow.catalogs.genders.map((item) => (
                          <option key={item.code} value={item.code}>
                            {item.label}
                          </option>
                        ))}
                      </Select>
                    </div>
                    <div className="ck-match-soft-summary">
                      <div className="ck-match-soft-summary__heading">
                        <span className="ck-match-soft-summary__label">
                          Ưu tiên từ hồ sơ của bạn
                        </span>
                        <Link
                          to="/profile"
                          className="ck-match-soft-summary__link"
                        >
                          Chỉnh sửa
                        </Link>
                      </div>
                      <div className="ck-match-soft-summary__items">
                        {goalLabel ? (
                          <Badge tone="accent">{goalLabel}</Badge>
                        ) : null}
                        {interestLabels.map((label) => (
                          <Badge key={label} tone="neutral">
                            {label}
                          </Badge>
                        ))}
                        {langLabel ? (
                          <Badge tone="neutral">{langLabel}</Badge>
                        ) : null}
                        {!goalLabel &&
                        interestLabels.length === 0 &&
                        !langLabel ? (
                          <span className="ck-match-section__note">
                            Chưa khai báo · vẫn có thể tìm bạn
                          </span>
                        ) : null}
                      </div>
                    </div>
                  </div>
                ) : null}
              </div>

              {flow.catalogsWarning ? (
                <MatchNoticeBanner
                  notice={{ tone: 'warning', message: flow.catalogsWarning }}
                />
              ) : null}

              {flow.notice ? <MatchNoticeBanner notice={flow.notice} /> : null}
            </form>
            <div className="ck-match-criteria__actions">
              <OptionalDeviceCheck />
              <Button
                type="submit"
                form="match-criteria-form"
                variant="primary"
                disabled={!canSubmit}
                loading={isSubmitting}
                leadingIcon={<Icon name="search" size={18} />}
              >
                Tìm Tomodachi
              </Button>
            </div>
          </section>
        </div>
        <PracticeAside />
      </div>
    </div>
  );
}

/** @param {{ flow: ReturnType<typeof useMatchingFlow>, onEditCriteria: () => void }} props */
function SearchingView({ flow, onEditCriteria }) {
  const search = flow.coordination?.search;
  if (!search) return null;

  const isCancelling = flow.pendingAction.startsWith('cancel-search');
  const { criteria } = search;
  const activeFilters = [
    criteria.filters?.countryCode
      ? `Quốc gia: ${getCatalogLabel(flow.catalogs.countries, criteria.filters.countryCode)}`
      : '',
    criteria.filters?.ageGroup
      ? `Nhóm tuổi: ${getCatalogLabel(flow.catalogs.ageGroups, criteria.filters.ageGroup)}`
      : '',
    criteria.filters?.gender
      ? `Giới tính: ${getCatalogLabel(flow.catalogs.genders, criteria.filters.gender)}`
      : '',
  ].filter(Boolean);

  return (
    <section
      className={`ck-match-stage ck-match-stage--searching${flow.longWaitVisible ? ' ck-match-stage--long-wait' : ''}`}
      aria-label="Trạng thái tìm bạn"
    >
      <div className="ck-match-searching-body">
        <Mascot
          className="ck-match-searching-mascot"
          asset={searchMascot}
          alt=""
          width="208"
          height="208"
        />
        <h1 tabIndex={-1}>
          {flow.longWaitVisible
            ? 'Đã tìm hơn 2 phút rồi…'
            : 'Đang tìm bạn phù hợp…'}
        </h1>
        {flow.longWaitVisible ? (
          <p>
            Hiện chưa có đối tác phù hợp.
            <br />
            Bạn có thể tiếp tục chờ hoặc điều chỉnh tiêu chí.
          </p>
        ) : (
          <>
            <p>Vui lòng chờ trong giây lát nhé.</p>
            <div
              className="ck-match-searching-elapsed"
              role="timer"
              aria-label={`Đã chờ ${formatElapsed(flow.elapsedSearchMs)}`}
            >
              <Icon name="clock" size={18} />
              <span>
                Đã chờ {formatElapsed(flow.elapsedSearchMs)} · Gợi ý sau 2 phút
              </span>
            </div>
          </>
        )}
        {!flow.longWaitVisible ? (
          <details className="ck-match-searching-details">
            <summary>Xem tiêu chí đang tìm</summary>
            <div
              className="ck-match-searching-tags"
              aria-label="Tiêu chí đang tìm"
            >
              <Badge tone="accent">{criteria.level}</Badge>
              <Badge tone="neutral">{criteria.desiredMinutes} phút</Badge>
              <Badge tone="neutral">
                {criteria.allowAdjacent ? 'Chênh 1 cấp' : 'Cùng cấp'}
              </Badge>
              {activeFilters.map((filter) => (
                <Badge key={filter} tone="neutral">
                  {filter}
                </Badge>
              ))}
            </div>
          </details>
        ) : null}

        {flow.longWaitVisible ? (
          <section
            className="ck-match-long-wait"
            aria-label="Gợi ý khi chờ lâu"
          >
            <div className="ck-match-long-wait__actions">
              <Button
                variant="secondary"
                size="compact"
                loading={isCancelling}
                onClick={onEditCriteria}
              >
                Sửa tiêu chí
              </Button>
              <Button
                variant="primary"
                size="compact"
                disabled={isCancelling}
                onClick={flow.continueWaiting}
              >
                Tiếp tục chờ
              </Button>
            </div>
            <div className="ck-match-long-wait__secondary">
              <details className="ck-match-long-wait__more">
                <summary>Cách khác</summary>
                <div className="ck-match-long-wait__alternatives">
                  <Button
                    variant="ghost"
                    size="compact"
                    disabled={isCancelling}
                    onClick={() => void flow.switchToInvitationFromSearch()}
                  >
                    Mời bằng mã
                  </Button>
                  <Button
                    variant="ghost"
                    size="compact"
                    disabled={isCancelling}
                    onClick={() => void flow.switchToReviewFromSearch()}
                  >
                    Ôn tập
                  </Button>
                </div>
              </details>
              <Button
                variant="ghost"
                size="compact"
                loading={isCancelling}
                onClick={() => void flow.cancelSearch()}
              >
                Hủy tìm
              </Button>
            </div>
          </section>
        ) : null}

        {flow.notice ? (
          <div className="mt-4 w-full text-left">
            <MatchNoticeBanner notice={flow.notice} />
          </div>
        ) : null}
      </div>
      {!flow.longWaitVisible ? (
        <div className="ck-match-stage__actions">
          <Button
            variant="secondary"
            loading={isCancelling}
            onClick={() => void flow.cancelSearch()}
          >
            Hủy tìm
          </Button>
        </div>
      ) : null}
    </section>
  );
}

/** @param {{ flow: ReturnType<typeof useMatchingFlow> }} props */
function ProposalView({ flow }) {
  const proposal = flow.proposal;
  if (!proposal) return null;

  const { partner } = proposal;
  const partnerLevel = partner.profile?.level ?? '';
  const isAccepting = flow.pendingAction.startsWith('accept-proposal');
  const isRejecting = flow.pendingAction.startsWith('reject-proposal');
  const isCancelling = flow.pendingAction.startsWith('cancel-proposal');
  const anyPending = Boolean(flow.pendingAction);

  // Frame 04 · Chờ đối phương xác nhận (node-id=11-5422)
  if (proposal.acceptedByMe && !proposal.acceptedByPartner) {
    return (
      <section
        className="ck-match-stage ck-match-stage--waiting"
        aria-label="Chờ đối phương xác nhận"
      >
        <Mascot asset={waitingMascot} alt="" width="150" height="150" />
        <h1 tabIndex={-1}>Đang chờ đối phương xác nhận…</h1>
        <p>Vui lòng đợi trong ít phút.</p>
        <div className="ck-match-waiting-body">
          <p
            className="ck-match-waiting-status"
            role="status"
            aria-live="polite"
          >
            Bạn đã đồng ý với đề nghị này.
          </p>

          <div className="ck-match-proposal-countdown-wrap">
            <SegmentedCountdown
              variant="ring"
              expiresAt={proposal.expiresAt}
              serverTime={flow.serverTime}
              totalSeconds={30}
              onExpire={flow.syncProposalOnExpire}
            />
          </div>

          {flow.notice ? (
            <div className="mt-4 w-full text-left">
              <MatchNoticeBanner notice={flow.notice} />
            </div>
          ) : null}
        </div>
        <div className="ck-match-stage__actions">
          <Button
            variant="secondary"
            loading={isCancelling}
            disabled={anyPending && !isCancelling}
            onClick={() => void flow.cancelActiveProposal()}
          >
            Hủy ghép
          </Button>
        </div>
      </section>
    );
  }

  // Frame 03 · Tìm được bạn (node-id=11-5275, Dialog 30-7759)
  return (
    <section
      className="ck-match-stage ck-match-stage--proposal"
      aria-label="Đề nghị ghép"
    >
      <h1 tabIndex={-1}>Đã tìm được bạn!</h1>
      <div className="ck-match-pair-avatars">
        <div className="ck-match-pair-avatars__person ck-match-pair-avatars__person--self">
          <div className="ck-match-pair-avatars__portrait">
            <Avatar
              name={flow.user?.displayName || 'Bạn'}
              src={chiikawaFace}
              size={64}
              toneKey={flow.user?.id}
            />
          </div>
          <strong>Bạn</strong>
          {flow.user?.profile?.level ? (
            <Badge tone="accent">{flow.user.profile.level}</Badge>
          ) : null}
        </div>
        <span className="ck-match-pair-avatars__line" aria-hidden="true">
          ↔
        </span>
        <div className="ck-match-pair-avatars__person ck-match-pair-avatars__person--partner">
          <div className="ck-match-pair-avatars__portrait">
            <Avatar
              name={partner.displayName}
              src={hachiwareFace}
              size={64}
              toneKey={partner.actorKey}
            />
          </div>
          <strong>{partner.displayName}</strong>
          {partnerLevel ? <Badge tone="accent">{partnerLevel}</Badge> : null}
        </div>
      </div>
      <div className="ck-match-proposal-duration">
        <Icon name="clock" size={18} />
        <span>Thời lượng: {proposal.suggestedMinutes} phút</span>
      </div>
      <p>Bắt đầu buổi luyện cùng nhau nhé!</p>

      <div className="ck-match-proposal-countdown-wrap">
        <Countdown
          expiresAt={proposal.expiresAt}
          serverTime={flow.serverTime}
          prefix="Xác nhận trong"
          onExpire={flow.syncProposalOnExpire}
        />
      </div>

      {flow.notice ? (
        <div className="mt-4">
          <MatchNoticeBanner notice={flow.notice} />
        </div>
      ) : null}
      <div className="ck-match-stage__actions">
        <Button
          variant="secondary"
          loading={isRejecting}
          disabled={anyPending && !isRejecting}
          onClick={() => void flow.respondProposal('reject')}
        >
          Từ chối
        </Button>
        <Button
          variant="primary"
          loading={isAccepting}
          disabled={anyPending && !isAccepting}
          onClick={() => void flow.respondProposal('accept')}
        >
          Đồng ý
        </Button>
      </div>
    </section>
  );
}

/** @param {{ flow: ReturnType<typeof useMatchingFlow>, onReturnToCriteria: () => void }} props */
function EndedView({ flow, onReturnToCriteria }) {
  const ending = {
    cancelled: {
      title: 'Đã hủy lượt tìm bạn',
      description: 'Bạn có thể thiết lập lượt mới bất cứ lúc nào.',
    },
    rejected: {
      title: 'Lần ghép này chưa thành công',
      description: 'Một bên đã bỏ qua đề nghị. Hãy thử tìm bạn khác nhé.',
    },
    expired: {
      title: 'Yêu cầu ghép đã hết hạn',
      description:
        'Đối phương chưa xác nhận trong thời gian quy định (30 giây).',
    },
    leaseExpired: {
      title: 'Lượt tìm đã hết hạn',
      description: 'Thời gian giữ chỗ đã kết thúc. Bạn có thể tìm lại.',
    },
  }[flow.endedReason] ?? {
    title: 'Lượt tìm đã kết thúc',
    description: 'Bạn có thể thiết lập lượt mới bất cứ lúc nào.',
  };

  return (
    <section
      className="ck-match-stage ck-match-stage--ended"
      aria-label="Lượt ghép đã kết thúc"
    >
      <Mascot asset={chiikawa} alt="" width="150" height="150" />
      <h1 tabIndex={-1}>{ending.title}</h1>
      <p>{ending.description}</p>
      {flow.notice ? <MatchNoticeBanner notice={flow.notice} /> : null}
      <div className="ck-match-stage__actions">
        <Button variant="secondary" onClick={flow.goHome}>
          {flow.endedReason === 'expired' ? 'Quay lại' : 'Về trang chủ'}
        </Button>
        <Button variant="primary" onClick={onReturnToCriteria}>
          {flow.endedReason === 'expired' ? 'Tìm lại' : 'Thiết lập lượt mới'}
        </Button>
      </div>
    </section>
  );
}

/** @param {{ flow: ReturnType<typeof useMatchingFlow> }} props */
function BusyOtherView({ flow }) {
  return (
    <section
      className="ck-match-stage ck-match-stage--ended"
      aria-label="Luồng luyện khác đang hoạt động"
    >
      <span className="ck-match-ended__icon" aria-hidden="true">
        <Icon name="lock" size={22} />
      </span>
      <h1 tabIndex={-1}>Bạn đang ở một luồng luyện tập khác</h1>
      <p className="ck-match-ended__subtitle">
        Hãy hoàn tất hoặc hủy phòng mời hiện tại trước khi tìm bạn tự động.
      </p>
      <div className="ck-match-stage__actions">
        <Button variant="ghost" onClick={flow.goHome}>
          Về trang chủ
        </Button>
        <Link to="/invitation" className="ck-button ck-button--primary">
          Xem phòng mời
        </Link>
      </div>
    </section>
  );
}

/**
 * SC-05: Practice entry and auto-matching flow.
 *
 * @param {{
 *   matchingApi?: import('./matching-api.js').MatchingApiAdapter,
 * }} [props]
 */
export function MatchPage({ matchingApi } = {}) {
  const flow = useMatchingFlow({ matchingApi });
  const showCriteria =
    flow.phase === 'criteria' ||
    (flow.phase === 'ended' && flow.endedReason === 'expired');
  const pageRef = useRef(/** @type {HTMLElement|null} */ (null));

  useEffect(() => {
    if (flow.phase === 'loading') return;
    const heading = pageRef.current?.querySelector(
      showCriteria ? '#match-criteria-heading' : 'h1[tabindex]',
    );
    if (heading instanceof HTMLElement) heading.focus({ preventScroll: true });
  }, [
    showCriteria,
    flow.phase,
    flow.longWaitVisible,
    flow.proposal?.acceptedByMe,
  ]);

  return (
    <section
      ref={pageRef}
      className={`ck-match-page${!showCriteria && flow.phase !== 'loading' ? ' ck-match-page--stage' : ''}`}
      data-screen-id="SC-05"
    >
      {flow.phase === 'loading' ? (
        <PracticePending
          active="match"
          message="Đang đồng bộ lượt luyện của bạn…"
        >
          {flow.notice ? <MatchNoticeBanner notice={flow.notice} /> : null}
          {flow.notice ? (
            <Button variant="ghost" onClick={flow.goHome}>
              Về trang chủ
            </Button>
          ) : null}
        </PracticePending>
      ) : null}

      {flow.phase === 'busyOther' ? <BusyOtherView flow={flow} /> : null}
      {showCriteria ? <CriteriaView flow={flow} /> : null}
      {flow.phase === 'searching' ? (
        <SearchingView
          flow={flow}
          onEditCriteria={() => void flow.editCriteriaFromSearch()}
        />
      ) : null}
      {flow.phase === 'proposal' ? <ProposalView flow={flow} /> : null}
      {flow.phase === 'ended' && !showCriteria ? (
        <EndedView flow={flow} onReturnToCriteria={flow.returnToCriteria} />
      ) : null}
    </section>
  );
}
