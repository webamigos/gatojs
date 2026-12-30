import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { within } from "storybook/test";
import {
  Combobox,
  ComboboxClear,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  ComboboxTrigger,
} from "@/components/ui/combobox";

const CITIES = ["Berlin", "Lisbon", "Oslo", "Prague", "Warsaw"];

interface CityComboboxProps {
  defaultValue: string | null;
  disabled: boolean;
}

function CityCombobox({ defaultValue, disabled }: CityComboboxProps) {
  return (
    <Combobox items={CITIES} defaultValue={defaultValue} disabled={disabled}>
      <ComboboxInput
        aria-label="City"
        placeholder="Choose a city"
        className="w-64"
      >
        {defaultValue !== null && !disabled && (
          <ComboboxClear aria-label="Clear the city" />
        )}
        <ComboboxTrigger aria-label="Show the cities" />
      </ComboboxInput>
      <ComboboxContent>
        <ComboboxEmpty>No city has this name.</ComboboxEmpty>
        <ComboboxList>
          {(city: string) => (
            <ComboboxItem key={city} value={city}>
              {city}
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  );
}

const meta = {
  title: "UI/Combobox",
  component: CityCombobox,
  args: { defaultValue: "Oslo", disabled: false },
} satisfies Meta<typeof CityCombobox>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Open: Story = {
  play: async ({ canvas, canvasElement, userEvent }) => {
    await userEvent.click(canvas.getByRole("combobox", { name: "City" }));
    await within(canvasElement.ownerDocument.body).findByRole("listbox");
  },
};
export const Placeholder: Story = { args: { defaultValue: null } };
export const Disabled: Story = { args: { disabled: true } };
