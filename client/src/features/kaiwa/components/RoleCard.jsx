import { Icon } from '../../../components/ui/controls.jsx';

/** @typedef {{name: string, nameVi: string, situation: string, situationVi?: string, goal: string, goalVi?: string, starter: string}} Role */
/** @param {{scenario: {title: string, vietnameseTitle?: string, background: string, backgroundVi?: string, sharedGoal: string, sharedGoalVi?: string, roles: Role[]}, roleIndex: number, translated: boolean, onTranslate: () => void, longContent: boolean, privateRole?: boolean, canTranslate?: boolean}} props */
export function RoleCard({
  scenario,
  roleIndex,
  translated,
  onTranslate,
  longContent,
  privateRole = false,
  canTranslate = true,
}) {
  const role = scenario.roles[roleIndex];
  /** @param {string} original @param {string} [vietnamese] */
  function localized(original, vietnamese) {
    return translated && vietnamese?.trim()
      ? { text: vietnamese, lang: 'vi' }
      : { text: original, lang: 'ja' };
  }
  const title = localized(scenario.title, scenario.vietnameseTitle);
  const sharedGoal = localized(scenario.sharedGoal, scenario.sharedGoalVi);
  const background = localized(scenario.background, scenario.backgroundVi);
  const situation = localized(role.situation, role.situationVi);
  const goal = localized(role.goal, role.goalVi);
  const partial =
    translated &&
    [title, sharedGoal, background, situation, goal].some(
      (field) => field.lang === 'ja',
    );
  return (
    <article className="ck-role-card">
      <div className="ck-card-heading">
        <div>
          <span className="ck-shared-label" lang={translated ? 'vi' : 'ja'}>
            {translated ? 'Tình huống chung' : '共通の場面'}
          </span>
          <h2 lang={title.lang}>{title.text}</h2>
        </div>
        <button
          type="button"
          className="ck-translate"
          aria-label={
            translated ? 'Xem thẻ tiếng Nhật' : 'Dịch thẻ sang tiếng Việt'
          }
          aria-pressed={translated}
          disabled={!canTranslate}
          onClick={onTranslate}
        >
          <Icon name="translate" size={18} />
          {translated ? '日本語' : 'Tiếng Việt'}
        </button>
      </div>
      {partial && (
        <p className="ck-translation-note">
          Phần chưa có bản dịch vẫn hiển thị bằng tiếng Nhật.
        </p>
      )}
      <div className="ck-shared-goal" lang={sharedGoal.lang}>
        {sharedGoal.text}
      </div>
      <div className="ck-role-heading">
        <span className="ck-role-letter">
          {privateRole ? '役' : roleIndex === 0 ? 'A' : 'B'}
        </span>
        <div>
          <span lang={translated ? 'vi' : 'ja'}>
            {translated ? 'Tên vai' : '役割'}
          </span>
          <h3 lang={translated ? 'vi' : 'ja'}>
            {privateRole
              ? translated
                ? 'Vai của bạn'
                : 'あなたの役割'
              : translated
                ? role.nameVi
                : role.name}
          </h3>
        </div>
        <span className="ck-private-label" lang={translated ? 'vi' : 'ja'}>
          <Icon name="lock" size={12} />
          {translated ? 'Chỉ bạn thấy' : 'あなただけに表示'}
        </span>
      </div>
      <dl className="ck-role-fields" lang={translated ? 'vi' : 'ja'}>
        <div>
          <dt>{translated ? 'Bối cảnh' : '背景'}</dt>
          <dd lang={background.lang}>{background.text}</dd>
        </div>
        <div>
          <dt>{translated ? 'Tình huống' : '状況'}</dt>
          <dd lang={situation.lang}>
            {longContent
              ? Array(6).fill(situation.text).join(' ')
              : situation.text}
          </dd>
        </div>
        <div>
          <dt>{translated ? 'Mục đích' : '目的'}</dt>
          <dd lang={goal.lang}>{goal.text}</dd>
        </div>
      </dl>
      {role.starter && (
        <div className="ck-starter" lang="ja">
          「{role.starter}」
        </div>
      )}
    </article>
  );
}
