import { useCallback } from 'react';
import { Link, useParams } from 'react-router';
import { Badge } from '../../components/ui/surfaces.jsx';
import { libraryPath, readLibrary } from '../library/library-api.js';
import { useLibraryPage } from '../library/library-hooks.js';
import { LibraryMore, LibraryStatus } from '../library/LibraryParts.jsx';
import { TopicDraftEditor } from './TopicDraftEditor.jsx';
import './admin-topics.css';

/**
 * @typedef {{
 *   id: string,
 *   kind: string,
 *   status: 'draft'|'published'|'hidden',
 *   version: number,
 *   title?: string,
 *   level?: string,
 *   draftPayload?: Record<string, unknown>,
 *   publishedPayload?: Record<string, unknown>,
 * }} TopicContentItem
 */

const statusLabels = {
  draft: 'Bản nháp',
  published: 'Đã xuất bản',
  hidden: 'Đã ẩn',
};

export function AdminTopicList() {
  const load = useCallback(
    /** @param {string|null} cursor @param {AbortSignal} signal */
    (cursor, signal) =>
      /** @type {Promise<import('../library/library-api.js').Page<TopicContentItem>>} */ (
        readLibrary(
          libraryPath('/admin/content', { kind: 'deck', cursor }),
          signal,
        )
      ),
    [],
  );
  const page = useLibraryPage(load);

  return (
    <div className="ck-admin-topics">
      <div className="ck-admin-topics__toolbar">
        <Link to="/admin" className="ck-admin-topics__back">
          Khu vực quản trị
        </Link>
        <Link
          to="new"
          className="ck-button ck-button--primary ck-button--compact"
        >
          Tạo chủ đề
        </Link>
      </div>
      <LibraryStatus
        {...page}
        empty={!page.data?.length}
        retry={page.reload}
        emptyText="Chưa có chủ đề."
      >
        <ul className="ck-admin-topics__list">
          {page.data?.map((item) => (
            <li key={item.id}>
              <Link to={encodeURIComponent(item.id)}>
                {item.title || item.id}
              </Link>
              {item.level ? <Badge tone="accent">{item.level}</Badge> : null}
              <span>{statusLabels[item.status]}</span>
            </li>
          ))}
        </ul>
        <LibraryMore {...page} />
      </LibraryStatus>
    </div>
  );
}

export function AdminTopicCreate() {
  return <TopicDraftEditor />;
}

export function AdminTopicEdit() {
  const { topicId = '' } = useParams();
  return <EditTopic key={topicId} topicId={topicId} />;
}

/** @param {{topicId:string}} props */
function EditTopic({ topicId }) {
  const load = useCallback(
    /** @param {string|null} _cursor @param {AbortSignal} signal */
    async (_cursor, signal) => ({
      items: [
        /** @type {TopicContentItem} */ (
          await readLibrary(
            '/admin/content/' + encodeURIComponent(topicId),
            signal,
          )
        ),
      ],
    }),
    [topicId],
  );
  const page = useLibraryPage(load);
  const item = page.data?.[0];

  return (
    <LibraryStatus
      {...page}
      empty={!item || item.kind !== 'deck'}
      retry={page.reload}
      emptyText="Không tìm thấy chủ đề."
    >
      {item?.kind === 'deck' ? (
        <TopicDraftEditor
          key={item.version}
          initialItem={item}
          reload={page.reload}
          reloading={page.pending}
        />
      ) : null}
    </LibraryStatus>
  );
}
