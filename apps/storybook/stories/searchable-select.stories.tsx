import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { useState } from "react";
import { SearchableSelect } from "@/shared/components/fields/searchable-select";
import type { SearchOptions } from "@/shared/lib/options/option-page";

const CITIES = [
  { value: "berlin", label: "Berlin" },
  { value: "lisbon", label: "Lisbon" },
  { value: "oslo", label: "Oslo" },
  { value: "prague", label: "Prague" },
  { value: "warsaw", label: "Warsaw" },
  {
    value: "warehouse",
    label: "The old warehouse at the railway station, only for returned goods",
  },
];

const searchCities: SearchOptions = async (query) => ({
  options: CITIES.filter(({ label }) =>
    label.toLowerCase().includes(query.toLowerCase()),
  ),
  hasMore: query === "",
});

const failToSearch: SearchOptions = async () => {
  throw new Error("The example has no server");
};

const searchWithoutEnd: SearchOptions = () => new Promise(() => {});

interface CitySelectProps {
  value: string | null;
  search?: SearchOptions;
  placeholder?: string;
  disabled: boolean;
  readOnly: boolean;
  invalid: boolean;
}

function CitySelect({ value, search, invalid, ...props }: CitySelectProps) {
  const [city, setCity] = useState(value);
  const field = {
    ...props,
    value: city,
    onChange: setCity,
    "aria-label": "City",
    "aria-invalid": invalid,
  };
  return (
    <div className="w-64">
      {search === undefined ? (
        <SearchableSelect {...field} options={CITIES} />
      ) : (
        <SearchableSelect
          {...field}
          search={search}
          selected={CITIES.find((option) => option.value === city)}
        />
      )}
    </div>
  );
}

const meta = {
  title: "Fields/SearchableSelect",
  component: CitySelect,
  args: {
    value: "oslo",
    placeholder: "Choose a city",
    disabled: false,
    readOnly: false,
    invalid: false,
  },
  argTypes: { search: { control: false } },
} satisfies Meta<typeof CitySelect>;

export default meta;
type Story = StoryObj<typeof meta>;

const openList: Story["play"] = async ({ canvas, userEvent }) => {
  await userEvent.click(canvas.getByRole("combobox", { name: "City" }));
};

export const Default: Story = {};
export const Placeholder: Story = { args: { value: null } };
export const Open: Story = { args: { value: null }, play: openList };
export const NothingFound: Story = {
  args: { value: null },
  play: async ({ canvas, userEvent }) => {
    await userEvent.type(canvas.getByRole("combobox", { name: "City" }), "zzz");
  },
};
export const SearchOnServer: Story = {
  args: { value: null, search: searchCities },
  play: openList,
};
export const Searching: Story = {
  args: { value: null, search: searchWithoutEnd },
  play: openList,
};
export const SearchFailed: Story = {
  args: { value: null, search: failToSearch },
  play: openList,
};
export const Disabled: Story = { args: { disabled: true } };
export const ReadOnly: Story = { args: { readOnly: true } };
export const WithError: Story = { args: { value: null, invalid: true } };
export const LongText: Story = { args: { value: "warehouse" } };
