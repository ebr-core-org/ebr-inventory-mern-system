import { useEffect, useId, useRef, useState, type ReactNode, type Ref } from 'react'
import TextField from '../../components/ui/TextField'
import { getItemBrands, getItemCategories } from '../../api/items'
import chevronIcon from '../../assets/icons/chevron-down.svg'
import Icon from '../../components/ui/Icon'
import type { ItemForm, ItemFormErrors } from './itemForm'

// The select option that switches the Category or Brand name field to typing.
const TYPE_NEW = '__type__'

// Categories and brands are saved uppercase with single spaces, so "car  care" picks CAR CARE.
const asSaved = (value: string) => value.trim().replace(/\s+/g, ' ').toUpperCase()

// The Category, Item description, Brand and Balance forwarded fields of Add Item and
// Edit Item. Loads its own category and brand choices; both can also be typed in. codeHint shows under Item description.
interface ItemFieldsProps {
  form: ItemForm
  errors: ItemFormErrors
  onChange: (name: keyof ItemForm, value: string) => void
  categoryRef?: Ref<HTMLSelectElement>
  codeRef?: Ref<HTMLInputElement>
  balanceHint?: ReactNode
  codeHint?: ReactNode
}

export default function ItemFields({ form, errors, onChange, categoryRef, codeRef, balanceHint, codeHint }: ItemFieldsProps) {
  const categoryId = useId()
  const brandId = useId()
  const [categories, setCategories] = useState<string[] | null>(null) // null while loading
  const [isTypingCategory, setIsTypingCategory] = useState(false)
  const categoryInputRef = useRef<HTMLInputElement>(null)
  const [brands, setBrands] = useState<string[] | null>(null) // null while loading
  const [isTypingBrand, setIsTypingBrand] = useState(false)
  const brandInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    getItemCategories()
      .then(setCategories)
      .catch(() => setCategories([]))
    getItemBrands()
      .then(setBrands)
      .catch(() => setBrands([]))
  }, [])

  const categoryValue = asSaved(form.category)
  const isListedCategory = !categories || !categoryValue || categories.includes(categoryValue)
  // A category that isn't in the list (typed before) shows in the text box.
  const showCategoryInput = isTypingCategory || !isListedCategory

  function handleCategorySelect(value: string) {
    if (value === TYPE_NEW) {
      setIsTypingCategory(true)
      onChange('category', '')
      // After the text box renders.
      setTimeout(() => categoryInputRef.current?.focus())
      return
    }
    setIsTypingCategory(false)
    onChange('category', value)
  }

  const brandValue = asSaved(form.brand)
  const isListedBrand = !brands || !brandValue || brands.includes(brandValue)
  // A brand that isn't in the list (typed before, or from an import) shows in the text box.
  const showBrandInput = isTypingBrand || !isListedBrand

  function handleBrandSelect(value: string) {
    if (value === TYPE_NEW) {
      setIsTypingBrand(true)
      onChange('brand', '')
      // After the text box renders.
      setTimeout(() => brandInputRef.current?.focus())
      return
    }
    setIsTypingBrand(false)
    onChange('brand', value)
  }

  return (
    <>
      <div className={`field ${errors.category ? 'has-error' : ''}`}>
        <label className="field-label" htmlFor={categoryId}>
          Category
          <span className="field-required"> *</span>
        </label>
        <div className="field-control">
          <select
            ref={categoryRef}
            id={categoryId}
            className="field-input field-select"
            required
            aria-invalid={!!errors.category}
            aria-describedby={errors.category ? `${categoryId}-error` : undefined}
            value={showCategoryInput ? TYPE_NEW : categoryValue}
            onChange={(e) => handleCategorySelect(e.target.value)}
          >
            <option value="" disabled>
              Select category
            </option>
            {/* Keeps an item's current category selectable while the list loads. */}
            {!categories && categoryValue && <option value={categoryValue}>{categoryValue}</option>}
            {categories?.map((category) => (
              <option key={category} value={category}>
                {category}
              </option>
            ))}
            <option value={TYPE_NEW}>Other – type a category…</option>
          </select>
          <div className="field-adornment field-adornment-icon" aria-hidden="true">
            <Icon src={chevronIcon} size={20} />
          </div>
        </div>
        {errors.category && (
          <p id={`${categoryId}-error`} className="field-error">
            {errors.category}
          </p>
        )}
      </div>

      {showCategoryInput && (
        <TextField
          ref={categoryInputRef}
          label="New category"
          required
          placeholder="e.g. CAR CARE"
          autoComplete="off"
          maxLength={60}
          value={form.category}
          onChange={(e) => onChange('category', e.target.value)}
          hint="Saved in capital letters; it's added to the list for the next items in every warehouse."
        />
      )}

      <TextField
        ref={codeRef}
        label="Item description"
        required
        placeholder="e.g. 185 R14 DUNLOP VANO1 (Size / Brand Name / Details)"
        autoComplete="off"
        value={form.code}
        onChange={(e) => onChange('code', e.target.value)}
        error={errors.code}
      />
      {codeHint}

      <div className="field">
        <label className="field-label" htmlFor={brandId}>
          Brand name
        </label>
        <div className="field-control">
          <select
            id={brandId}
            className="field-input field-select"
            value={showBrandInput ? TYPE_NEW : brandValue}
            onChange={(e) => handleBrandSelect(e.target.value)}
          >
            <option value="">No brand</option>
            {/* Keeps an item's current brand selectable while the list loads. */}
            {!brands && brandValue && <option value={brandValue}>{brandValue}</option>}
            {brands?.map((brand) => (
              <option key={brand} value={brand}>
                {brand}
              </option>
            ))}
            <option value={TYPE_NEW}>Other – type a brand name…</option>
          </select>
          <div className="field-adornment field-adornment-icon" aria-hidden="true">
            <Icon src={chevronIcon} size={20} />
          </div>
        </div>
      </div>

      {showBrandInput && (
        <TextField
          ref={brandInputRef}
          label="New brand name"
          placeholder="e.g. DUNLOP"
          autoComplete="off"
          value={form.brand}
          onChange={(e) => onChange('brand', e.target.value)}
          hint="Saved in capital letters; it's added to the list for the next items."
        />
      )}

      <TextField
        label="Balance forwarded"
        type="number"
        inputMode="numeric"
        step="1"
        placeholder="0"
        value={form.balanceForwarded}
        onChange={(e) => onChange('balanceForwarded', e.target.value)}
        error={errors.balanceForwarded}
        hint={balanceHint}
      />

      <TextField
        label="Low stock at (optional)"
        type="number"
        inputMode="numeric"
        min="0"
        step="1"
        placeholder="No alert"
        value={form.lowStockThreshold ?? ''}
        onChange={(e) => onChange('lowStockThreshold', e.target.value)}
        error={errors.lowStockThreshold}
      />
    </>
  )
}
