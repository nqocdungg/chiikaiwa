import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { ConnectionState } from 'livekit-client';
import { KaiwaRoom } from '../features/kaiwa/KaiwaRoom.jsx';
import * as demoData from './kaiwa-fixtures.js';

const previewData = {
  ...demoData,
  decks: [
    {
      title: 'Ở quán cà phê',
      japaneseTitle: 'カフェで',
      level: 'N5–N4',
      count: 8,
    },
    {
      title: 'Đời sống đại học',
      japaneseTitle: '大学生活',
      level: 'N4',
      count: 6,
    },
    {
      title: 'Việc làm thêm',
      japaneseTitle: 'アルバイト',
      level: 'N4–N3',
      count: 7,
    },
  ],
};
const states = [
  'connected',
  'preparing',
  'chat',
  'long-chat',
  'reconnecting',
  'device-error',
  'denied',
  'share',
  'share-picking',
  'share-pending',
  'share-self',
  'share-partner',
  'share-releasing',
  'share-error',
  'share-reconnecting',
];

/** @type {Record<string, import('../features/kaiwa/screen-share.js').ScreenShareView>} */
const shareStates = {
  'share-picking': { action: null, status: 'Đang chọn màn hình chia sẻ…' },
  'share-pending': { action: null, status: 'Đang xin quyền chia sẻ màn hình…' },
  'share-self': { action: 'stop' },
  'share-partner': { action: null },
  'share-releasing': {
    action: null,
    status: 'Đang trả quyền chia sẻ màn hình…',
  },
  'share-error': {
    action: 'claim',
    error: 'Bạn đã hủy hoặc trình duyệt từ chối chia sẻ màn hình.',
  },
};

export function RoomPreview() {
  const [query, setQuery] = useSearchParams();
  const [initialDevices, setInitialDevices] = useState({
    microphone: false,
    camera: false,
  });
  const view = states.includes(query.get('state') ?? '')
    ? (query.get('state') ?? 'connected')
    : 'connected';

  /** @param {string} next @param {{microphone?: boolean, camera?: boolean}} [devices] */
  function showView(next, devices = {}) {
    setInitialDevices({
      microphone: !!devices.microphone,
      camera: !!devices.camera,
    });
    query.set('state', next);
    setQuery(query);
  }

  return (
    <div className="ck-room-preview">
      {query.get('clean') !== '1' && (
        <div className="ck-room-preview-toolbar">
          <strong>Xem trước UI · Dữ liệu mẫu, không kết nối phòng thật</strong>
          <label>
            Trạng thái{' '}
            <select
              value={view}
              onChange={(event) => showView(event.target.value)}
            >
              {states.map((state) => (
                <option key={state}>{state}</option>
              ))}
            </select>
          </label>
        </div>
      )}
      <PreviewContent
        key={view}
        view={view}
        initialDevices={initialDevices}
        onView={showView}
      />
    </div>
  );
}

/** @param {{view: string, initialDevices: {microphone: boolean, camera: boolean}, onView: (view: string, devices?: {microphone?: boolean, camera?: boolean}) => void}} props */
function PreviewContent({ view, initialDevices, onView }) {
  const navigate = useNavigate();
  const [mic, setMic] = useState(initialDevices.microphone);
  const [camera, setCamera] = useState(initialDevices.camera);
  const [share, setShare] = useState(view);
  const shareDemo = view.startsWith('share');
  const reconnecting = view === 'reconnecting' || view === 'share-reconnecting';
  const ownerKey =
    share === 'share-self'
      ? 'user:a'
      : share === 'share-partner'
        ? 'user:b'
        : undefined;
  const example = demoData.scenarios[0];
  /** @type {import('../features/kaiwa/screen-share.js').ScreenShareView} */
  const screenShare = shareStates[share] ?? {
    action: reconnecting ? null : 'claim',
  };
  const [messages, setMessages] = useState(
    view === 'long-chat'
      ? Array.from({ length: 25 }, (_, index) => ({
          id: String(index),
          sender: index % 2 ? 'user:a' : 'user:b',
          text: 'こんにちは。もう一度お願いします。'.repeat(10),
        }))
      : [
          { id: '1', sender: 'user:b', text: 'よろしくお願いします！' },
          {
            id: '2',
            sender: 'user:a',
            text: 'こちらこそ、よろしくお願いします。',
          },
        ],
  );
  const member = {
    getTrackPublication: () => undefined,
    isCameraEnabled: false,
    isMicrophoneEnabled: true,
  };
  const media = {
    room: {
      state: reconnecting
        ? ConnectionState.Reconnecting
        : ConnectionState.Connected,
      localParticipant: {
        ...member,
        identity: 'user:a',
        isCameraEnabled: camera,
        isMicrophoneEnabled: mic,
      },
      remoteParticipants: new Map(reconnecting ? [] : [['user:b', member]]),
      canPlaybackAudio: true,
    },
    pendingDevices: new Set(),
    deviceErrors: new Map(
      view === 'device-error'
        ? [
            [
              'camera',
              'Trình duyệt từ chối camera. Bạn vẫn có thể chat và rời phòng.',
            ],
          ]
        : [],
    ),
    async setDevice(
      /** @type {'microphone'|'camera'} */ device,
      /** @type {boolean} */ enabled,
    ) {
      if (device === 'camera') setCamera(enabled);
      else setMic(enabled);
    },
    async send(/** @type {string} */ text) {
      setMessages((previous) => [
        ...previous,
        { id: crypto.randomUUID(), sender: 'user:a', text },
      ]);
    },
  };
  /** @type {ReturnType<typeof import('../features/kaiwa/use-session-room.js').useSessionRoom>} */
  const live = {
    session:
      view === 'denied'
        ? null
        : {
            id: 'preview',
            status:
              view === 'preparing'
                ? 'preparing'
                : reconnecting
                  ? 'reconnecting'
                  : 'active',
            version: 1,
            members: [
              { actorKey: 'user:a', displayName: 'Minh Anh' },
              { actorKey: 'user:b', displayName: 'An Nhiên' },
            ],
            controllerKey: 'user:a',
            activeDurationMs: 78000,
            selectionRemainingMs: 45000,
            screenShare: {
              state:
                share === 'share-pending'
                  ? 'granting'
                  : share === 'share-releasing'
                    ? 'revoking'
                    : ownerKey
                      ? 'active'
                      : 'idle',
              ownerKey:
                ownerKey ??
                (['share-pending', 'share-releasing'].includes(share)
                  ? 'user:a'
                  : undefined),
            },
            ...(shareDemo && {
              currentCard: {
                title: example.vietnameseTitle,
                context: example.backgroundVi,
                objective: example.sharedGoalVi,
                myRole: example.roles[0].situation,
                myRoleVietnamese: example.roles[0].situationVi,
              },
            }),
          },
    media:
      view === 'preparing' || view === 'denied'
        ? null
        : /** @type {any} */ (media),
    messages,
    error: view === 'denied' ? 'Quyền truy cập phiên đã hết hạn.' : '',
    mediaError: '',
    accessDenied: view === 'denied',
    connecting: false,
    leaving: false,
    screenShare,
    claimScreen: async () => setShare('share-self'),
    stopScreen: async () => setShare('share'),
    connect: async (tracks = []) => {
      for (const [, track] of tracks) track.stop();
      onView('connected', {
        microphone: tracks.some(([device]) => device === 'microphone'),
        camera: tracks.some(([device]) => device === 'camera'),
      });
    },
    leave: async () => onView('denied'),
    refresh: () => {},
  };
  return (
    <div className="ck-app ck-app--room ck-room-view">
      <div className="ck-room-route">
        <KaiwaRoom
          initialStage="selecting"
          initialPanel={['chat', 'long-chat'].includes(view) ? 'chat' : null}
          longContent={false}
          initialNoteError={false}
          showDemoTools={false}
          onHome={() => navigate('/__dev/components')}
          live={live}
          demoData={shareDemo ? undefined : previewData}
          previewShare={
            ownerKey ? { ownerKey, content: <SharedMenu /> } : undefined
          }
        />
      </div>
    </div>
  );
}

function SharedMenu() {
  return (
    <div className="ck-share-sample" lang="ja">
      <div>
        <small lang="vi">Nội dung chia sẻ mẫu</small>
        <strong>カフェメニュー</strong>
      </div>
      <dl>
        <div>
          <dt>アイスコーヒー</dt>
          <dd>¥450</dd>
        </div>
        <div>
          <dt>抹茶ラテ</dt>
          <dd>¥580</dd>
        </div>
        <div>
          <dt>ゆずソーダ</dt>
          <dd>¥520</dd>
        </div>
      </dl>
    </div>
  );
}
