import { strict as assert } from "node:assert";
import { test } from "node:test";
import { renderToStaticMarkup as render } from "react-dom/server";
import { Button } from "../src/ui/button";
import { Chip } from "../src/ui/chip";
import { Input } from "../src/ui/input";
import { Progress } from "../src/ui/progress";
import { SearchField } from "../src/ui/search-field";
import { SegmentedControl } from "../src/ui/segmented-control";
import { SettingRow, SettingsGroup } from "../src/ui/settings-group";
import { Sparkline } from "../src/ui/sparkline";
import { Switch } from "../src/ui/switch";
import { TraceLine, TraceTitle } from "../src/ui/trace";

test("ordinary controls never submit a form by accident and asChild preserves link semantics", () => {
  assert.match(render(<Button>编辑</Button>), /type="button"/);
  assert.match(render(<Button type="submit">保存</Button>), /type="submit"/);
  const link = render(<Button asChild><a href="/settings">设置</a></Button>);
  assert.match(link, /^<a /);
  assert.doesNotMatch(link, /type="button"/);
  assert.match(render(<Chip selected>当前</Chip>), /aria-pressed="true"/);
  assert.doesNotMatch(render(<Input type="file" hidden />), /class=/);
});

test("search preserves the input value, clear button and read-only states", () => {
  const populated = render(<SearchField aria-label="搜索设置" defaultValue="菜单" />);
  assert.match(populated, /type="search"/);
  assert.match(populated, /value="菜单"/);
  assert.match(populated, /aria-label="清空搜索"/);
  assert.doesNotMatch(render(<SearchField aria-label="查找" value="菜单" readOnly />), /<button/);
  assert.doesNotMatch(render(<SearchField aria-label="查找" />), /<button/);
});

test("settings use native form associations, switch state and independent radio names", () => {
  const options = [["system", "跟随系统"], ["dark", "深色"]] as const;
  const html = render(
    <SettingsGroup>
      <SettingRow label="启用提醒" htmlFor="notifications">
        <Switch id="notifications" defaultChecked />
      </SettingRow>
      <SegmentedControl label="外观" options={options} defaultValue="dark" />
      <SegmentedControl label="预览" options={options} value="system" />
    </SettingsGroup>,
  );
  assert.match(html, /<label for="notifications">启用提醒/);
  assert.match(html, /role="switch".+?checked=""/);
  const inputs = Array.from(html.matchAll(/<input[^>]+type="radio"[^>]+>/g), ([tag]) => tag);
  const names = inputs.map((tag) => tag.match(/name="([^"]+)"/)?.[1]);
  assert.equal(new Set(names).size, 2);
  assert.equal(names[0], names[1]);
  assert.equal(names[2], names[3]);
  assert.deepEqual(inputs.map((tag) => tag.includes("checked=")), [false, true, true, false]);
});

test("pending text and the switch thumb use contrast-tested pairs without fading the whole control", () => {
  const pending = render(<TraceLine status="pending"><TraceTitle>等待授权</TraceTitle></TraceLine>);
  assert.match(pending, /data-\[status=pending\]:text-content-tertiary/);
  assert.doesNotMatch(pending, /opacity-/);
  const toggle = render(<Switch aria-label="语音输入" />);
  assert.match(toggle, /bg-content-tertiary /);
  assert.match(toggle, /before:bg-surface-raised /);
  assert.match(toggle, /checked:bg-highlight /);
  assert.match(toggle, /checked:before:bg-on-highlight /);
  assert.match(toggle, /enabled:hover:ring-/);
  const chip = render(<Chip selected>自动互译</Chip>);
  assert.match(chip, /enabled:hover:border-focus/);
  assert.doesNotMatch(chip, /hover:bg-/);
});

test("clamped and indeterminate progress agree with the value exposed to assistive technology", () => {
  const high = render(<Progress value={190} max={50} />);
  assert.match(high, /aria-valuenow="50"/);
  assert.match(high, /transform:scaleX\(1\)/);
  assert.match(render(<Progress value={-20} />), /aria-valuenow="0"/);
  const pending = render(<Progress value={NaN} />);
  assert.match(pending, /data-state="indeterminate"/);
  assert.doesNotMatch(pending, /aria-valuenow=|NaN/);
});

test("a dense chart exposes one native slider and the selected reading", () => {
  const points = Array.from({ length: 42 }, (_, index) => ({
    id: String(index), value: index, label: `第 ${index + 1} 日，${index} 次`,
  }));
  const html = render(<Sparkline aria-label="每日用量" points={points} defaultValue="4" />);
  assert.equal(html.match(/type="range"/g)?.length, 1);
  assert.match(html, /aria-valuetext="第 5 日，4 次"/);
  assert.match(html, /max="41"/);
  assert.equal(render(<Sparkline aria-label="无用量" points={[]} />), "");
});
