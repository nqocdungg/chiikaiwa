import { useId, useState } from 'react';
import {
  getAsset,
  resolveTopicLandmark,
  searchAssets,
} from '../../../../shared/asset-library/registry.js';
import { AssetImage } from '../../components/assets/AssetImage.jsx';
import { Button } from '../../components/ui/controls.jsx';
import { Input, Select } from '../../components/ui/forms.jsx';

const landmarks = searchAssets({ type: 'landmark' });

const categories = [...new Set(landmarks.map(({ category }) => category))]
  .map((category) => ({
    id: category,
    label:
      landmarks.find((asset) => asset.category === category)?.label ??
      category.replaceAll('_', ' '),
  }))
  .sort((a, b) => a.label.localeCompare(b.label, 'vi'));

/**
 * @param {{
 *   topic: { id?: string, topicKey: string, title: string, description: string },
 *   value: string,
 *   onChange: (id: string) => void,
 *   disabled?: boolean,
 * }} props
 */
export function LandmarkPicker({ topic, value, onChange, disabled = false }) {
  const pickerId = useId();
  const [open, setOpen] = useState(false);
  const [category, setCategory] = useState('');
  const [query, setQuery] = useState('');
  const suggestion = resolveTopicLandmark(topic);
  const registered = getAsset(value);
  const selected = registered?.type === 'landmark' ? registered : undefined;
  const preview = selected ?? suggestion;
  const matches = searchAssets({
    type: 'landmark',
    category: category || undefined,
    query,
  });

  return (
    <fieldset className="ck-admin-landmarks" disabled={disabled}>
      <legend>Minh họa landmark</legend>
      <div className="ck-admin-landmarks__selection">
        {preview ? (
          <div className="ck-admin-landmarks__preview">
            <AssetImage assetId={preview.id} alt="" />
          </div>
        ) : null}
        <div className="ck-admin-landmarks__summary" aria-live="polite">
          <strong>{value ? 'Landmark đã chọn' : 'Landmark gợi ý'}</strong>
          <span>
            {value
              ? (selected?.label ?? value)
              : (suggestion?.label ?? 'Tự động')}
          </span>
          {value ? <small>{value}</small> : null}
          {value && !selected ? (
            <p>Asset này không còn trong thư viện.</p>
          ) : null}
          {selected?.status === 'deprecated' ? (
            <p>Asset này đã ngừng gợi ý.</p>
          ) : null}
        </div>
        <div className="ck-admin-landmarks__actions">
          <Button
            size="compact"
            aria-expanded={open}
            aria-controls={pickerId}
            onClick={() => setOpen(!open)}
          >
            {open ? 'Thu gọn thư viện' : 'Duyệt thư viện'}
          </Button>
          {value ? (
            <Button variant="ghost" size="compact" onClick={() => onChange('')}>
              Dùng landmark tự động
            </Button>
          ) : null}
        </div>
      </div>

      <div id={pickerId} hidden={!open} className="ck-admin-landmarks__catalog">
        <div className="ck-admin-landmarks__filters">
          <Input
            type="search"
            label="Tìm landmark"
            placeholder="Tên, thẻ hoặc Asset ID"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') event.preventDefault();
            }}
          />
          <Select
            label="Danh mục landmark"
            value={category}
            onChange={(event) => setCategory(event.target.value)}
          >
            <option value="">Tất cả danh mục</option>
            {categories.map(({ id, label }) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </Select>
        </div>
        {matches.length ? (
          <div
            className="ck-admin-landmarks__tiles"
            role="group"
            aria-label="Landmark trong thư viện"
          >
            {matches.map((asset) => (
              <button
                key={asset.id}
                type="button"
                className="ck-admin-landmarks__tile"
                aria-pressed={asset.id === value}
                onClick={() => onChange(asset.id)}
              >
                <AssetImage assetId={asset.id} alt="" loading="lazy" />
                <strong>{asset.label}</strong>
                <small>{asset.id}</small>
              </button>
            ))}
          </div>
        ) : (
          <p role="status">Không tìm thấy landmark phù hợp.</p>
        )}
      </div>
    </fieldset>
  );
}
