import type { ReactNode } from "react";
import type { MovementPattern } from "../core/exercises";

/**
 * 动作库详情小人演示：内联 SVG 火柴人，按动作模式分类，
 * CSS keyframes 驱动关节旋转/位移循环演示（样式在 styles.css .exfig 一段）。
 * 朱砂线条、手账风；简洁模式 / reduced-motion 时静止第一帧。
 * 坐标系 viewBox 200×150，地面 y=134。
 */

function G({ anim, origin, far, children }: {
  anim?: string; origin?: string; far?: boolean; children: ReactNode;
}) {
  const cls = [anim ? `anim ${anim}` : "", far ? "far" : ""].filter(Boolean).join(" ");
  return (
    <g className={cls || undefined}
      style={origin ? { transformOrigin: origin } : undefined}>
      {children}
    </g>
  );
}

function Seg({ x1, y1, x2, y2, eq }: {
  x1: number; y1: number; x2: number; y2: number; eq?: boolean;
}) {
  return <line className={eq ? "eq" : "ln"} x1={x1} y1={y1} x2={x2} y2={y2} />;
}

function Head({ cx, cy }: { cx: number; cy: number }) {
  return <circle className="head" cx={cx} cy={cy} r={9} />;
}

/** 杠铃：横杆 + 两端片（示意线）。 */
function Bar({ x, y, len = 64 }: { x: number; y: number; len?: number }) {
  const h = len / 2;
  return (
    <g>
      <Seg eq x1={x - h} y1={y} x2={x + h} y2={y} />
      <circle className="plate" cx={x - h + 4} cy={y} r={10} />
      <circle className="plate" cx={x + h - 4} cy={y} r={10} />
    </g>
  );
}

/** 哑铃：短杆 + 两端小片。 */
function DB({ x, y }: { x: number; y: number }) {
  return (
    <g>
      <Seg eq x1={x - 9} y1={y} x2={x + 9} y2={y} />
      <Seg eq x1={x - 7} y1={y - 6} x2={x - 7} y2={y + 6} />
      <Seg eq x1={x + 7} y1={y - 6} x2={x + 7} y2={y + 6} />
    </g>
  );
}

function Ground() {
  return <line className="ground" x1={18} y1={134} x2={182} y2={134} />;
}

/** 侧面站立腿：髋( x,80) 膝( x,107) 踝( x,132)。 */
function LegSide({ x, far, thighAnim, shinAnim }: {
  x: number; far?: boolean; thighAnim?: string; shinAnim?: string;
}) {
  return (
    <G anim={thighAnim} origin={`${x}px 80px`} far={far}>
      <Seg x1={x} y1={80} x2={x} y2={107} />
      <G anim={shinAnim} origin={`${x}px 107px`}>
        <Seg x1={x} y1={107} x2={x} y2={132} />
        <Seg x1={x} y1={132} x2={x + 12} y2={132} />
      </G>
    </G>
  );
}

/** 侧面手臂：肩→肘→腕，hand 画在腕部（随前臂动）。 */
function ArmSide({ sx, sy, ex, ey, wx, wy, far, uarmAnim, farmAnim, hand }: {
  sx: number; sy: number; ex: number; ey: number; wx: number; wy: number;
  far?: boolean; uarmAnim?: string; farmAnim?: string; hand?: ReactNode;
}) {
  return (
    <G anim={uarmAnim} origin={`${sx}px ${sy}px`} far={far}>
      <Seg x1={sx} y1={sy} x2={ex} y2={ey} />
      <G anim={farmAnim} origin={`${ex}px ${ey}px`}>
        <Seg x1={ex} y1={ey} x2={wx} y2={wy} />
        {hand}
      </G>
    </G>
  );
}

/** 侧面躯干+头：髋( x,80) 肩( x,44)，children 放手臂/杠铃。 */
function TorsoSide({ x, anim, children }: {
  x: number; anim?: string; children?: ReactNode;
}) {
  return (
    <G anim={anim} origin={`${x}px 80px`}>
      <Seg x1={x} y1={80} x2={x} y2={44} />
      <Head cx={x} cy={31} />
      {children}
    </G>
  );
}

/** 正面躯干+头+双腿（侧平举/耸肩共用），children 放手臂。 */
function FrontBody({ anim, children }: { anim?: string; children?: ReactNode }) {
  return (
    <>
      <Seg x1={100} y1={80} x2={88} y2={106} />
      <Seg x1={88} y1={106} x2={86} y2={132} />
      <Seg x1={100} y1={80} x2={112} y2={106} />
      <Seg x1={112} y1={106} x2={114} y2={132} />
      <G anim={anim}>
        <Seg x1={100} y1={80} x2={100} y2={44} />
        <Seg x1={82} y1={46} x2={118} y2={46} />
        <Head cx={100} cy={31} />
        {children}
      </G>
    </>
  );
}

function SquatScene() {
  const arms = (x: number, far?: boolean) => (
    <G far={far}>
      <Seg x1={x} y1={44} x2={x - 18} y2={58} />
      <Seg x1={x - 18} y1={58} x2={x - 4} y2={42} />
    </G>
  );
  return (
    <>
      <Ground />
      <G anim="a-squat-body">
        <LegSide x={88} far thighAnim="a-squat-thigh" shinAnim="a-squat-shin" />
        <LegSide x={96} thighAnim="a-squat-thigh" shinAnim="a-squat-shin" />
        <TorsoSide x={96} anim="a-squat-torso">
          {arms(88, true)}
          <Bar x={96} y={40} />
          {arms(96)}
        </TorsoSide>
      </G>
    </>
  );
}

function HingeScene() {
  const arm = (x: number, far?: boolean) => (
    <ArmSide sx={x} sy={44} ex={x} ey={66} wx={x} wy={88} far={far}
      uarmAnim="a-hinge-arm" hand={far ? undefined : <Bar x={x} y={90} len={56} />} />
  );
  return (
    <>
      <Ground />
      <G anim="a-hinge-body">
        <LegSide x={88} far thighAnim="a-hinge-thigh" shinAnim="a-hinge-shin" />
        <LegSide x={96} thighAnim="a-hinge-thigh" shinAnim="a-hinge-shin" />
        <TorsoSide x={96} anim="a-hinge-torso">
          {arm(88, true)}
          {arm(96)}
        </TorsoSide>
      </G>
    </>
  );
}

/** 躺凳场景共用（卧推/飞鸟）：凳面 y=96，头在右。 */
function BenchBody({ children }: { children?: ReactNode }) {
  return (
    <>
      <Ground />
      <Seg eq x1={36} y1={98} x2={156} y2={98} />
      <Seg eq x1={48} y1={98} x2={48} y2={132} />
      <Seg eq x1={144} y1={98} x2={144} y2={132} />
      <Seg x1={80} y1={92} x2={68} y2={114} />
      <Seg x1={68} y1={114} x2={68} y2={132} />
      <Seg x1={68} y1={132} x2={80} y2={132} />
      <Seg x1={80} y1={92} x2={122} y2={92} />
      <Head cx={136} cy={90} />
      {children}
    </>
  );
}

function PressScene() {
  const arm = (x: number, far?: boolean) => (
    <ArmSide sx={x} sy={92} ex={x} ey={68} wx={x} wy={46} far={far}
      uarmAnim="a-press-uarm" farmAnim="a-press-farm"
      hand={far ? undefined : <Bar x={x} y={44} len={60} />} />
  );
  return (
    <BenchBody>
      {arm(114, true)}
      {arm(122)}
    </BenchBody>
  );
}

function FlyScene() {
  const arm = (x: number, far?: boolean) => (
    <ArmSide sx={x} sy={92} ex={x} ey={68} wx={x} wy={46} far={far}
      uarmAnim="a-fly-uarm" farmAnim="a-fly-farm"
      hand={<DB x={x} y={44} />} />
  );
  return (
    <BenchBody>
      {arm(114, true)}
      {arm(122)}
    </BenchBody>
  );
}

function RowScene() {
  const arm = (x: number, far?: boolean) => (
    <ArmSide sx={x} sy={58} ex={x} ey={82} wx={x} wy={104} far={far}
      uarmAnim="a-row-uarm" farmAnim="a-row-farm"
      hand={far ? undefined : <Bar x={x} y={106} len={52} />} />
  );
  return (
    <>
      <Ground />
      <LegSide x={80} far />
      <LegSide x={88} />
      <Seg x1={88} y1={80} x2={120} y2={58} />
      <Head cx={132} cy={48} />
      {arm(112, true)}
      {arm(120)}
    </>
  );
}

function PulldownScene() {
  const arm = (x: number, far?: boolean) => (
    <ArmSide sx={x} sy={64} ex={x} ey={40} wx={x} wy={20} far={far}
      uarmAnim="a-pull-uarm" farmAnim="a-pull-farm" />
  );
  return (
    <>
      <Ground />
      <Seg eq x1={66} y1={104} x2={112} y2={104} />
      <Seg eq x1={76} y1={104} x2={76} y2={132} />
      <Seg x1={92} y1={100} x2={118} y2={104} />
      <Seg x1={118} y1={104} x2={118} y2={130} />
      <Seg x1={118} y1={130} x2={130} y2={130} />
      <Seg x1={92} y1={100} x2={92} y2={64} />
      <Head cx={92} cy={51} />
      {arm(84, true)}
      {arm(92)}
      <G anim="a-pull-bar">
        <Seg eq x1={92} y1={-40} x2={92} y2={18} />
        <Seg eq x1={60} y1={18} x2={124} y2={18} />
      </G>
    </>
  );
}

function OverheadScene() {
  const arm = (x: number, far?: boolean) => (
    <ArmSide sx={x} sy={52} ex={x} ey={30} wx={x} wy={12} far={far}
      uarmAnim="a-oh-uarm" farmAnim="a-oh-farm" hand={<DB x={x} y={10} />} />
  );
  return (
    <>
      <Ground />
      <Seg x1={88} y1={86} x2={88} y2={110} />
      <Seg x1={88} y1={110} x2={88} y2={132} />
      <Seg x1={96} y1={86} x2={96} y2={110} />
      <Seg x1={96} y1={110} x2={96} y2={132} />
      <Seg x1={96} y1={132} x2={108} y2={132} />
      <Seg x1={96} y1={86} x2={96} y2={52} />
      <Head cx={96} cy={39} />
      {arm(88, true)}
      {arm(96)}
    </>
  );
}

function LateralScene() {
  return (
    <>
      <Ground />
      <FrontBody>
        <ArmSide sx={82} sy={46} ex={76} ey={68} wx={74} wy={90}
          uarmAnim="a-lat-l" farmAnim="a-lat-fl" hand={<DB x={74} y={92} />} />
        <ArmSide sx={118} sy={46} ex={124} ey={68} wx={126} wy={90}
          uarmAnim="a-lat-r" farmAnim="a-lat-fr" hand={<DB x={126} y={92} />} />
      </FrontBody>
    </>
  );
}

function CurlScene() {
  const arm = (x: number, far?: boolean) => (
    <ArmSide sx={x} sy={44} ex={x} ey={66} wx={x} wy={88} far={far}
      farmAnim="a-curl-farm"
      hand={far ? undefined : <Bar x={x} y={90} len={48} />} />
  );
  return (
    <>
      <Ground />
      <LegSide x={88} far />
      <LegSide x={96} />
      <TorsoSide x={96}>
        {arm(88, true)}
        {arm(96)}
      </TorsoSide>
    </>
  );
}

function PushdownScene() {
  const arm = (x: number, far?: boolean) => (
    <ArmSide sx={x} sy={44} ex={x + 6} ey={66} wx={x + 6} wy={88} far={far}
      farmAnim="a-push-farm"
      hand={far ? undefined : <Seg eq x1={x - 4} y1={90} x2={x + 16} y2={90} />} />
  );
  return (
    <>
      <Ground />
      <Seg eq x1={130} y1={4} x2={126} y2={66} />
      <LegSide x={88} far />
      <LegSide x={96} />
      <TorsoSide x={96}>
        {arm(88, true)}
        {arm(96)}
      </TorsoSide>
    </>
  );
}

function LegpressScene() {
  return (
    <>
      <Ground />
      <Seg eq x1={34} y1={118} x2={66} y2={62} />
      <Seg eq x1={128} y1={66} x2={140} y2={122} />
      <Seg x1={74} y1={96} x2={54} y2={72} />
      <Head cx={46} cy={60} />
      <ArmSide sx={54} sy={72} ex={66} ey={90} wx={76} wy={102} />
      <G anim="a-legpress-thigh" origin="74px 96px" far>
        <Seg x1={74} y1={92} x2={100} y2={80} />
        <G anim="a-legpress-shin" origin="100px 80px">
          <Seg x1={100} y1={80} x2={124} y2={98} />
        </G>
      </G>
      <G anim="a-legpress-thigh" origin="74px 96px">
        <Seg x1={74} y1={96} x2={104} y2={84} />
        <G anim="a-legpress-shin" origin="104px 84px">
          <Seg x1={104} y1={84} x2={128} y2={102} />
          <Seg x1={128} y1={102} x2={134} y2={90} />
        </G>
      </G>
    </>
  );
}

function LegextScene() {
  return (
    <>
      <Ground />
      <Seg eq x1={58} y1={104} x2={116} y2={104} />
      <Seg eq x1={66} y1={104} x2={66} y2={132} />
      <Seg x1={84} y1={100} x2={84} y2={64} />
      <Head cx={84} cy={51} />
      <ArmSide sx={84} sy={64} ex={76} ey={86} wx={72} wy={102} />
      <Seg x1={84} y1={100} x2={116} y2={100} />
      <G anim="a-legext-shin" origin="116px 100px">
        <Seg x1={116} y1={100} x2={116} y2={126} />
        <circle className="plate" cx={122} cy={122} r={6} />
      </G>
    </>
  );
}

function LegcurlScene() {
  return (
    <>
      <Ground />
      <Seg eq x1={30} y1={104} x2={158} y2={104} />
      <Seg eq x1={44} y1={104} x2={44} y2={132} />
      <Seg eq x1={144} y1={104} x2={144} y2={132} />
      <Seg x1={86} y1={98} x2={128} y2={98} />
      <Head cx={140} cy={96} />
      <ArmSide sx={124} sy={98} ex={134} ey={114} wx={140} wy={102} />
      <Seg x1={86} y1={98} x2={60} y2={100} />
      <G anim="a-legcurl-shin" origin="60px 100px">
        <Seg x1={60} y1={100} x2={34} y2={102} />
        <circle className="plate" cx={32} cy={96} r={6} />
      </G>
    </>
  );
}

function CalfScene() {
  return (
    <>
      <Ground />
      <Seg eq x1={66} y1={128} x2={122} y2={128} />
      <Seg eq x1={74} y1={128} x2={74} y2={134} />
      <G anim="a-calf-body">
        <LegSide x={88} far />
        <Seg x1={96} y1={80} x2={96} y2={107} />
        <Seg x1={96} y1={107} x2={96} y2={124} />
        <TorsoSide x={96}>
          <ArmSide sx={88} sy={44} ex={88} ey={66} wx={88} wy={88} far
            hand={<DB x={88} y={90} />} />
          <ArmSide sx={96} sy={44} ex={96} ey={66} wx={96} wy={88}
            hand={<DB x={96} y={90} />} />
        </TorsoSide>
      </G>
      <G anim="a-calf-foot" origin="110px 128px">
        <Seg x1={96} y1={124} x2={110} y2={128} />
      </G>
    </>
  );
}

function CoreScene() {
  return (
    <>
      <Ground />
      <Seg eq x1={34} y1={122} x2={166} y2={122} />
      <Seg x1={84} y1={114} x2={64} y2={94} />
      <Seg x1={64} y1={94} x2={52} y2={118} />
      <Seg x1={52} y1={118} x2={64} y2={118} />
      <G anim="a-core-torso" origin="84px 114px">
        <Seg x1={84} y1={114} x2={118} y2={112} />
        <Head cx={130} cy={108} />
        <Seg x1={112} y1={112} x2={98} y2={102} />
        <Seg x1={98} y1={102} x2={110} y2={96} />
      </G>
    </>
  );
}

function ShrugScene() {
  return (
    <>
      <Ground />
      <FrontBody anim="a-shrug">
        <ArmSide sx={82} sy={46} ex={76} ey={68} wx={74} wy={90}
          hand={<DB x={74} y={92} />} />
        <ArmSide sx={118} sy={46} ex={124} ey={68} wx={126} wy={90}
          hand={<DB x={126} y={92} />} />
      </FrontBody>
    </>
  );
}

function CarryScene() {
  const arm = (x: number, far?: boolean) => (
    <ArmSide sx={x} sy={44} ex={x} ey={66} wx={x} wy={88} far={far}
      hand={<DB x={x} y={92} />} />
  );
  return (
    <>
      <Ground />
      <G anim="a-carry-body">
        <LegSide x={88} far thighAnim="a-carry-thigh2" />
        <LegSide x={96} thighAnim="a-carry-thigh" />
        <TorsoSide x={96}>
          {arm(88, true)}
          {arm(96)}
        </TorsoSide>
      </G>
    </>
  );
}

function AbductionScene() {
  return (
    <>
      <Ground />
      <Seg eq x1={64} y1={98} x2={136} y2={98} />
      <Seg eq x1={74} y1={98} x2={74} y2={132} />
      <Seg eq x1={126} y1={98} x2={126} y2={132} />
      <Seg x1={100} y1={94} x2={100} y2={58} />
      <Seg x1={84} y1={60} x2={116} y2={60} />
      <Head cx={100} cy={45} />
      <ArmSide sx={84} sy={60} ex={78} ey={80} wx={80} wy={96} />
      <ArmSide sx={116} sy={60} ex={122} ey={80} wx={120} wy={96} />
      <G anim="a-abd-l" origin="100px 94px">
        <Seg x1={100} y1={94} x2={82} y2={110} />
        <Seg x1={82} y1={110} x2={80} y2={132} />
      </G>
      <G anim="a-abd-r" origin="100px 94px">
        <Seg x1={100} y1={94} x2={118} y2={110} />
        <Seg x1={118} y1={110} x2={120} y2={132} />
      </G>
    </>
  );
}

function KickbackScene() {
  return (
    <>
      <Ground />
      <Seg eq x1={140} y1={4} x2={84} y2={124} />
      <LegSide x={96} />
      <G anim="a-kick-thigh" origin="88px 80px" far>
        <Seg x1={88} y1={80} x2={88} y2={107} />
        <G anim="a-kick-shin" origin="88px 107px">
          <Seg x1={88} y1={107} x2={88} y2={132} />
          <Seg x1={88} y1={132} x2={100} y2={132} />
        </G>
      </G>
      <Seg x1={96} y1={80} x2={116} y2={56} />
      <Head cx={127} cy={46} />
      <ArmSide sx={116} sy={56} ex={128} ey={76} wx={136} wy={92} />
    </>
  );
}


/** 臀推：上背靠凳、杠铃压髋，髋部绕肩支点上下顶。 */
function HipThrustScene() {
  return (
    <>
      <Ground />
      <Seg eq x1={30} y1={92} x2={80} y2={92} />
      <Seg eq x1={40} y1={92} x2={40} y2={132} />
      <Seg eq x1={72} y1={92} x2={72} y2={132} />
      <Seg x1={112} y1={98} x2={148} y2={104} />
      <Seg x1={148} y1={104} x2={148} y2={132} />
      <Seg x1={148} y1={132} x2={160} y2={132} />
      <G anim="a-hipthrust" origin="78px 88px">
        <Seg x1={78} y1={88} x2={112} y2={98} />
        <Head cx={64} cy={82} />
        <Seg x1={80} y1={90} x2={62} y2={100} />
        <Bar x={112} y={94} len={56} />
      </G>
    </>
  );
}

/** 臀桥：躺地屈膝，臀部绕肩支点抬起放下，无杠铃。 */
function GluteBridgeScene() {
  return (
    <>
      <Ground />
      <Seg eq x1={30} y1={130} x2={170} y2={130} />
      <Seg x1={104} y1={122} x2={134} y2={98} />
      <Seg x1={134} y1={98} x2={142} y2={130} />
      <Seg x1={142} y1={130} x2={154} y2={130} />
      <G anim="a-glutebridge" origin="66px 122px">
        <Seg x1={66} y1={122} x2={104} y2={122} />
        <Head cx={52} cy={120} />
        <Seg x1={70} y1={124} x2={92} y2={128} />
      </G>
    </>
  );
}

/** 俯卧撑：俯撑身体绕脚尖上下，肘屈伸。 */
function PushupScene() {
  const arm = (sx: number, far?: boolean) => (
    <ArmSide sx={sx} sy={84} ex={sx + 2} ey={108} wx={sx + 6} wy={130}
      far={far} uarmAnim="a-pushup-uarm" farmAnim="a-pushup-farm" />
  );
  return (
    <>
      <Ground />
      <G anim="a-pushup-body" origin="44px 130px">
        <Seg x1={44} y1={130} x2={92} y2={104} />
        <Seg x1={92} y1={104} x2={132} y2={84} />
        <Head cx={146} cy={78} />
        {arm(124, true)}
        {arm(132)}
      </G>
    </>
  );
}

/** 引体向上：正面悬垂，身体升向横杆（与坐姿下拉分开）。 */
function PullupScene() {
  return (
    <>
      <Ground />
      <Seg eq x1={52} y1={18} x2={148} y2={18} />
      <Seg eq x1={58} y1={18} x2={58} y2={60} />
      <Seg eq x1={142} y1={18} x2={142} y2={60} />
      <Seg x1={80} y1={18} x2={74} y2={38} />
      <Seg x1={120} y1={18} x2={126} y2={38} />
      <G anim="a-pullup-body">
        <Seg x1={74} y1={38} x2={84} y2={56} />
        <Seg x1={126} y1={38} x2={116} y2={56} />
        <Seg x1={84} y1={56} x2={116} y2={56} />
        <Head cx={100} cy={44} />
        <Seg x1={100} y1={56} x2={100} y2={92} />
        <Seg x1={100} y1={92} x2={90} y2={114} />
        <Seg x1={90} y1={114} x2={94} y2={132} />
        <Seg x1={100} y1={92} x2={110} y2={114} />
        <Seg x1={110} y1={114} x2={106} y2={132} />
      </G>
    </>
  );
}

/** 双杠臂屈伸：正面双杠支撑，身体上下（与绳索下压分开）。 */
function DipScene() {
  return (
    <>
      <Ground />
      <Seg eq x1={56} y1={66} x2={88} y2={66} />
      <Seg eq x1={112} y1={66} x2={144} y2={66} />
      <Seg eq x1={64} y1={66} x2={64} y2={132} />
      <Seg eq x1={136} y1={66} x2={136} y2={132} />
      <Seg x1={76} y1={66} x2={70} y2={48} />
      <Seg x1={124} y1={66} x2={130} y2={48} />
      <G anim="a-dip-body">
        <Seg x1={70} y1={48} x2={84} y2={40} />
        <Seg x1={130} y1={48} x2={116} y2={40} />
        <Seg x1={84} y1={40} x2={116} y2={40} />
        <Head cx={100} cy={28} />
        <Seg x1={100} y1={40} x2={100} y2={78} />
        <Seg x1={100} y1={78} x2={90} y2={100} />
        <Seg x1={90} y1={100} x2={82} y2={118} />
        <Seg x1={100} y1={78} x2={110} y2={100} />
        <Seg x1={110} y1={100} x2={118} y2={118} />
      </G>
    </>
  );
}

/** 坐姿腿弯举：坐姿小腿向座椅下方勾（与俯卧腿弯举分开）。 */
function LegCurlSeatedScene() {
  return (
    <>
      <Ground />
      <Seg eq x1={52} y1={104} x2={118} y2={104} />
      <Seg eq x1={60} y1={104} x2={60} y2={132} />
      <Seg eq x1={58} y1={104} x2={58} y2={64} />
      <Seg x1={80} y1={100} x2={80} y2={64} />
      <Head cx={80} cy={51} />
      <ArmSide sx={80} sy={64} ex={72} ey={86} wx={68} wy={102} />
      <Seg x1={80} y1={100} x2={114} y2={100} />
      <Seg eq x1={96} y1={92} x2={118} y2={92} />
      <G anim="a-legcurlseat-shin" origin="114px 100px">
        <Seg x1={114} y1={100} x2={114} y2={126} />
        <circle className="plate" cx={108} cy={122} r={6} />
      </G>
    </>
  );
}

/** 反向飞鸟：俯身双臂直臂向两侧后方打开（与躺凳飞鸟分开）。 */
function RevFlyScene() {
  const arm = (x: number, far?: boolean) => (
    <ArmSide sx={x} sy={58} ex={x} ey={82} wx={x} wy={104} far={far}
      uarmAnim="a-revfly-uarm" hand={<DB x={x} y={106} />} />
  );
  return (
    <>
      <Ground />
      <LegSide x={80} far />
      <LegSide x={88} />
      <Seg x1={88} y1={80} x2={120} y2={58} />
      <Head cx={132} cy={48} />
      {arm(112, true)}
      {arm(120)}
    </>
  );
}

/** 面拉：站姿绳索拉向脸、肘外展（与划船分开）。 */
function FacePullScene() {
  return (
    <>
      <Ground />
      <circle className="plate" cx={154} cy={38} r={7} />
      <Seg eq x1={154} y1={31} x2={154} y2={4} />
      <LegSide x={88} far />
      <LegSide x={96} />
      <TorsoSide x={96}>
        <ArmSide sx={88} sy={44} ex={104} ey={52} wx={122} wy={44} far
          farmAnim="a-facepull-farm" />
        <ArmSide sx={96} sy={44} ex={112} ey={54} wx={128} wy={42}
          farmAnim="a-facepull-farm" />
      </TorsoSide>
      <G anim="a-facepull-rope">
        <Seg eq x1={148} y1={40} x2={128} y2={42} />
      </G>
    </>
  );
}

/** 山羊挺身：髋抵垫、脚跟勾住，躯干绕髋起落。 */
function HyperextScene() {
  return (
    <>
      <Ground />
      <Seg eq x1={66} y1={122} x2={96} y2={88} />
      <Seg eq x1={96} y1={88} x2={112} y2={96} />
      <Seg eq x1={104} y1={92} x2={104} y2={132} />
      <Seg eq x1={58} y1={118} x2={74} y2={118} />
      <Seg x1={104} y1={90} x2={82} y2={112} />
      <Seg x1={82} y1={112} x2={66} y2={116} />
      <G anim="a-hyperext-torso" origin="104px 90px">
        <Seg x1={104} y1={90} x2={140} y2={70} />
        <Head cx={152} cy={62} />
        <Seg x1={134} y1={74} x2={120} y2={88} />
        <Seg x1={120} y1={88} x2={134} y2={92} />
      </G>
    </>
  );
}

/** 绳索夹胸：站姿正面双臂由两侧向中间合拢（与躺凳飞鸟分开）。 */
function CableFlyScene() {
  return (
    <>
      <Ground />
      <Seg eq x1={34} y1={30} x2={72} y2={62} />
      <Seg eq x1={166} y1={30} x2={128} y2={62} />
      <circle className="plate" cx={32} cy={28} r={6} />
      <circle className="plate" cx={168} cy={28} r={6} />
      <FrontBody>
        <ArmSide sx={82} sy={46} ex={64} ey={56} wx={50} wy={70}
          uarmAnim="a-cablefly-l" />
        <ArmSide sx={118} sy={46} ex={136} ey={56} wx={150} wy={70}
          uarmAnim="a-cablefly-r" />
      </FrontBody>
    </>
  );
}


/* ---- 2026-12-31 补：原 32 个错位动作专属场景（姿势/平面/关节对齐） ---- */

/** 前平举：侧面直臂向前抬到肩高（与正面侧平举分开）。 */
function FrontRaiseScene() {
  return (
    <>
      <Ground />
      <LegSide x={88} far />
      <LegSide x={96} />
      <TorsoSide x={96}>
        <ArmSide sx={88} sy={44} ex={88} ey={66} wx={88} wy={88} far
          hand={<DB x={88} y={90} />} />
        <G anim="a-rot-neg80" origin="96px 44px">
          <Seg x1={96} y1={44} x2={96} y2={88} />
          <DB x={96} y={92} />
        </G>
      </TorsoSide>
    </>
  );
}

/** 直臂下压：站姿高位绳索，直臂弧线压向大腿（与坐姿下拉分开）。 */
function StraightArmScene() {
  return (
    <>
      <Ground />
      <circle className="plate" cx={158} cy={22} r={7} />
      <Seg eq x1={158} y1={15} x2={158} y2={4} />
      <LegSide x={80} far />
      <LegSide x={88} />
      <Seg x1={88} y1={80} x2={96} y2={46} />
      <Head cx={100} cy={33} />
      <G anim="a-rot55" origin="96px 46px">
        <Seg x1={96} y1={46} x2={138} y2={18} />
        <Seg eq x1={130} y1={12} x2={146} y2={24} />
      </G>
      <Seg eq x1={152} y1={26} x2={140} y2={20} />
    </>
  );
}

/** 北欧腿弯举：跪垫、脚踝压住，身体一条线绕膝前倾（与俯卧腿弯举分开）。 */
function NordicScene() {
  return (
    <>
      <Ground />
      <Seg eq x1={44} y1={126} x2={110} y2={126} />
      <Seg eq x1={40} y1={104} x2={40} y2={126} />
      <Seg x1={52} y1={122} x2={84} y2={122} />
      <G anim="a-rot28" origin="84px 122px">
        <Seg x1={84} y1={122} x2={84} y2={72} />
        <Seg x1={84} y1={72} x2={84} y2={44} />
        <Head cx={84} cy={31} />
        <Seg x1={84} y1={52} x2={100} y2={66} />
        <Seg x1={100} y1={66} x2={86} y2={76} />
      </G>
    </>
  );
}

/** 蚌式开合：侧卧屈膝脚跟相贴，上膝像蚌壳打开（与坐姿外展机分开）。 */
function ClamshellScene() {
  return (
    <>
      <Ground />
      <Seg eq x1={24} y1={128} x2={176} y2={128} />
      <Head cx={42} cy={108} />
      <Seg x1={50} y1={112} x2={92} y2={112} />
      <Seg x1={54} y1={114} x2={40} y2={126} />
      <Seg x1={92} y1={114} x2={118} y2={100} />
      <Seg x1={118} y1={100} x2={104} y2={124} />
      <G anim="a-rot-neg35" origin="92px 110px">
        <Seg x1={92} y1={110} x2={120} y2={98} />
        <Seg x1={120} y1={98} x2={106} y2={122} />
      </G>
    </>
  );
}

/** 站姿绳索髋外展：扶架单腿向侧打开，低位绳索套脚踝。 */
function CableAbductionScene() {
  return (
    <>
      <Ground />
      <Seg eq x1={34} y1={20} x2={34} y2={132} />
      <circle className="plate" cx={34} cy={122} r={6} />
      <Seg x1={100} y1={80} x2={100} y2={44} />
      <Seg x1={84} y1={46} x2={116} y2={46} />
      <Head cx={100} cy={31} />
      <ArmSide sx={84} sy={46} ex={62} ey={58} wx={40} wy={66} />
      <ArmSide sx={116} sy={46} ex={122} ey={68} wx={120} wy={90} />
      <Seg x1={100} y1={80} x2={92} y2={106} />
      <Seg x1={92} y1={106} x2={90} y2={132} />
      <G anim="a-rot-neg28" origin="100px 80px">
        <Seg x1={100} y1={80} x2={108} y2={106} />
        <Seg x1={108} y1={106} x2={110} y2={132} />
        <Seg eq x1={40} y1={122} x2={108} y2={128} />
      </G>
    </>
  );
}

/** 绳索卷腹：跪姿抱绳在头侧，躯干卷起（与仰卧卷腹分开）。 */
function CableCrunchScene() {
  return (
    <>
      <Ground />
      <circle className="plate" cx={162} cy={20} r={7} />
      <Seg eq x1={162} y1={13} x2={162} y2={4} />
      <Seg x1={84} y1={126} x2={112} y2={126} />
      <Seg x1={92} y1={126} x2={92} y2={100} />
      <G anim="a-rot35" origin="92px 100px">
        <Seg x1={92} y1={100} x2={98} y2={62} />
        <Head cx={102} cy={49} />
        <Seg x1={98} y1={64} x2={116} y2={50} />
        <Seg x1={116} y1={50} x2={108} y2={40} />
        <Seg eq x1={108} y1={40} x2={156} y2={24} />
      </G>
    </>
  );
}

/** 悬垂举腿：悬垂横杆，直腿卷起（与仰卧卷腹分开）。 */
function LegRaiseScene() {
  return (
    <>
      <Ground />
      <Seg eq x1={52} y1={16} x2={148} y2={16} />
      <Seg x1={88} y1={16} x2={92} y2={44} />
      <Seg x1={112} y1={16} x2={108} y2={44} />
      <Seg x1={92} y1={44} x2={108} y2={44} />
      <Head cx={100} cy={34} />
      <Seg x1={100} y1={44} x2={100} y2={80} />
      <G anim="a-rot-neg68" origin="100px 80px">
        <Seg x1={100} y1={80} x2={94} y2={106} />
        <Seg x1={94} y1={106} x2={94} y2={130} />
        <Seg x1={100} y1={80} x2={107} y2={106} />
        <Seg x1={107} y1={106} x2={107} y2={130} />
      </G>
    </>
  );
}

/** 平板支撑：前臂撑地身体一条线（与仰卧卷腹分开）。 */
function PlankScene() {
  return (
    <>
      <Ground />
      <Seg eq x1={24} y1={130} x2={176} y2={130} />
      <G anim="a-bob-sm">
        <Seg x1={44} y1={128} x2={96} y2={104} />
        <Seg x1={96} y1={104} x2={136} y2={92} />
        <Head cx={150} cy={88} />
        <Seg x1={134} y1={94} x2={132} y2={122} />
        <Seg x1={132} y1={122} x2={112} y2={126} />
      </G>
    </>
  );
}

/** 死虫式：仰卧对侧手脚伸展，另一侧屈膝举臂（与卷腹分开）。 */
function DeadBugScene() {
  return (
    <>
      <Ground />
      <Seg eq x1={24} y1={128} x2={176} y2={128} />
      <Seg x1={70} y1={120} x2={112} y2={120} />
      <Head cx={56} cy={118} />
      <Seg x1={104} y1={118} x2={100} y2={92} />
      <Seg x1={100} y1={92} x2={118} y2={92} />
      <Seg x1={112} y1={120} x2={108} y2={94} />
      <Seg x1={108} y1={94} x2={126} y2={100} />
      <G anim="a-rot18" origin="104px 118px">
        <Seg x1={104} y1={118} x2={76} y2={88} />
      </G>
      <G anim="a-rot-neg14" origin="112px 120px">
        <Seg x1={112} y1={120} x2={148} y2={112} />
        <Seg x1={148} y1={112} x2={164} y2={118} />
      </G>
    </>
  );
}

/** 反向卷腹：仰卧屈膝，骨盆卷起臀离地（与上腹卷腹分开）。 */
function ReverseCrunchScene() {
  return (
    <>
      <Ground />
      <Seg eq x1={24} y1={128} x2={176} y2={128} />
      <Seg x1={62} y1={120} x2={102} y2={120} />
      <Head cx={48} cy={118} />
      <Seg x1={68} y1={122} x2={44} y2={126} />
      <G anim="a-rot-neg22" origin="102px 120px">
        <Seg x1={102} y1={120} x2={118} y2={92} />
        <Seg x1={118} y1={92} x2={100} y2={76} />
        <Seg x1={102} y1={122} x2={124} y2={96} />
        <Seg x1={124} y1={96} x2={108} y2={80} />
      </G>
    </>
  );
}

/** 俄罗斯转体：坐姿微后倾抱铃，躯干左右转（与仰卧卷腹分开）。 */
function RussianTwistScene() {
  return (
    <>
      <Ground />
      <Seg eq x1={40} y1={128} x2={160} y2={128} />
      <Seg x1={96} y1={116} x2={126} y2={100} />
      <Seg x1={126} y1={100} x2={140} y2={116} />
      <G anim="a-twist" origin="96px 116px">
        <Seg x1={96} y1={116} x2={84} y2={76} />
        <Head cx={80} cy={62} />
        <Seg x1={86} y1={82} x2={108} y2={94} />
        <Seg x1={108} y1={94} x2={124} y2={88} />
        <DB x={128} y={88} />
      </G>
    </>
  );
}

/** 侧平板支撑：单肘撑、身体一条线、另一臂上举。 */
function SidePlankScene() {
  return (
    <>
      <Ground />
      <Seg eq x1={24} y1={130} x2={176} y2={130} />
      <G anim="a-bob-sm">
        <Seg x1={42} y1={126} x2={98} y2={104} />
        <Seg x1={98} y1={104} x2={134} y2={86} />
        <Head cx={148} cy={80} />
        <Seg x1={132} y1={88} x2={130} y2={118} />
        <Seg x1={130} y1={118} x2={110} y2={124} />
        <Seg x1={130} y1={86} x2={120} y2={52} />
      </G>
    </>
  );
}

/** 握力器捏握：握力器特写，两柄捏合（与农夫行走分开）。 */
function GripperScene() {
  return (
    <>
      <Ground />
      <circle className="plate" cx={100} cy={42} r={13} />
      <circle className="plate" cx={100} cy={42} r={6} />
      <G anim="a-rot20" origin="100px 48px">
        <Seg eq x1={92} y1={50} x2={70} y2={118} />
        <Seg x1={78} y1={92} x2={92} y2={100} />
        <Seg x1={74} y1={104} x2={88} y2={112} />
      </G>
      <G anim="a-rot-neg20" origin="100px 48px">
        <Seg eq x1={108} y1={50} x2={130} y2={118} />
        <Seg x1={122} y1={92} x2={108} y2={100} />
        <Seg x1={126} y1={104} x2={112} y2={112} />
      </G>
    </>
  );
}

/** 腕弯举：前臂贴凳固定，只动手腕卷铃（与肘弯举分开）。 */
function WristCurlScene() {
  return (
    <>
      <Ground />
      <Seg eq x1={36} y1={104} x2={140} y2={104} />
      <Seg eq x1={48} y1={104} x2={48} y2={132} />
      <Seg eq x1={128} y1={104} x2={128} y2={132} />
      <Seg x1={62} y1={66} x2={84} y2={98} />
      <Seg x1={84} y1={98} x2={122} y2={98} />
      <G anim="a-rot-neg68" origin="122px 98px">
        <Seg x1={122} y1={98} x2={142} y2={104} />
        <DB x={146} y={106} />
      </G>
    </>
  );
}

/** 过头臂屈伸：大臂贴耳，前臂由脑后伸直过头（与绳索下压分开）。 */
function OverheadExtScene() {
  return (
    <>
      <Ground />
      <LegSide x={88} far />
      <LegSide x={96} />
      <TorsoSide x={96}>
        <Seg x1={96} y1={44} x2={100} y2={18} />
        <G anim="a-rot-neg72" origin="100px 18px">
          <Seg x1={100} y1={18} x2={82} y2={34} />
          <DB x={78} y={36} />
        </G>
      </TorsoSide>
    </>
  );
}

/** 法式臂屈伸：躺凳大臂垂直，杠下放到额头上方。 */
function FrenchPressScene() {
  return (
    <BenchBody>
      <Seg x1={122} y1={92} x2={122} y2={64} />
      <G anim="a-rot62" origin="122px 64px">
        <Seg x1={122} y1={64} x2={122} y2={40} />
        <Bar x={122} y={38} len={52} />
      </G>
    </BenchBody>
  );
}

/** 俯身臂屈伸：俯身大臂贴身平行地面，前臂向后伸直。 */
function TricepKickbackScene() {
  return (
    <>
      <Ground />
      <LegSide x={80} far />
      <LegSide x={88} />
      <Seg x1={88} y1={80} x2={122} y2={58} />
      <Head cx={134} cy={48} />
      <Seg x1={118} y1={60} x2={94} y2={68} />
      <G anim="a-rot-neg58" origin="94px 68px">
        <Seg x1={94} y1={68} x2={92} y2={92} />
        <DB x={92} y={96} />
      </G>
    </>
  );
}

/** 凳上臂屈伸：双手撑凳边，臀贴凳沿下沉（与双杠分开）。 */
function BenchDipScene() {
  return (
    <>
      <Ground />
      <Seg eq x1={36} y1={88} x2={84} y2={88} />
      <Seg eq x1={46} y1={88} x2={46} y2={132} />
      <Seg eq x1={76} y1={88} x2={76} y2={132} />
      <G anim="a-bob">
        <Seg x1={88} y1={96} x2={92} y2={60} />
        <Head cx={94} cy={47} />
        <Seg x1={90} y1={66} x2={80} y2={86} />
        <Seg x1={88} y1={96} x2={126} y2={106} />
        <Seg x1={126} y1={106} x2={150} y2={126} />
        <Seg x1={150} y1={126} x2={162} y2={126} />
      </G>
    </>
  );
}

/** 蝴蝶机夹胸：坐姿胸前垫臂合拢（与躺凳飞鸟分开）。 */
function PecDeckScene() {
  return (
    <>
      <Ground />
      <Seg eq x1={70} y1={104} x2={130} y2={104} />
      <Seg eq x1={100} y1={104} x2={100} y2={132} />
      <Seg x1={100} y1={100} x2={88} y2={118} />
      <Seg x1={88} y1={118} x2={86} y2={132} />
      <Seg x1={100} y1={100} x2={112} y2={118} />
      <Seg x1={112} y1={118} x2={114} y2={132} />
      <Seg x1={100} y1={100} x2={100} y2={58} />
      <Seg x1={84} y1={60} x2={116} y2={60} />
      <Head cx={100} cy={45} />
      <G anim="a-rot-neg42" origin="84px 60px">
        <Seg x1={84} y1={60} x2={58} y2={70} />
        <Seg x1={58} y1={70} x2={58} y2={44} />
        <Seg eq x1={50} y1={44} x2={66} y2={44} />
      </G>
      <G anim="a-rot42" origin="116px 60px">
        <Seg x1={116} y1={60} x2={142} y2={70} />
        <Seg x1={142} y1={70} x2={142} y2={44} />
        <Seg eq x1={134} y1={44} x2={150} y2={44} />
      </G>
    </>
  );
}

/** 器械反向飞鸟：胸贴垫坐姿，双臂向两侧后方打开（与俯身哑铃分开）。 */
function RevFlyMachineScene() {
  return (
    <>
      <Ground />
      <Seg eq x1={70} y1={104} x2={130} y2={104} />
      <Seg eq x1={100} y1={104} x2={100} y2={132} />
      <Seg eq x1={88} y1={52} x2={112} y2={52} />
      <Seg eq x1={88} y1={52} x2={88} y2={92} />
      <Seg eq x1={112} y1={52} x2={112} y2={92} />
      <Seg eq x1={88} y1={92} x2={112} y2={92} />
      <Head cx={100} cy={40} />
      <Seg x1={100} y1={92} x2={88} y2={116} />
      <Seg x1={88} y1={116} x2={86} y2={132} />
      <Seg x1={100} y1={92} x2={112} y2={116} />
      <Seg x1={112} y1={116} x2={114} y2={132} />
      <G anim="a-rot35" origin="88px 62px">
        <Seg x1={88} y1={62} x2={60} y2={78} />
        <Seg eq x1={52} y1={72} x2={62} y2={86} />
      </G>
      <G anim="a-rot-neg35" origin="112px 62px">
        <Seg x1={112} y1={62} x2={140} y2={78} />
        <Seg eq x1={138} y1={72} x2={148} y2={86} />
      </G>
    </>
  );
}

/** 绳索后束飞鸟：双手交叉拉对侧绳，向两侧打开（与俯身哑铃分开）。 */
function CableRearFlyScene() {
  return (
    <>
      <Ground />
      <circle className="plate" cx={30} cy={34} r={6} />
      <circle className="plate" cx={170} cy={34} r={6} />
      <Seg eq x1={36} y1={38} x2={118} y2={66} />
      <Seg eq x1={164} y1={38} x2={82} y2={66} />
      <FrontBody>
        <G anim="a-rot-neg38" origin="82px 46px">
          <Seg x1={82} y1={46} x2={112} y2={68} />
        </G>
        <G anim="a-rot38" origin="118px 46px">
          <Seg x1={118} y1={46} x2={88} y2={68} />
        </G>
      </FrontBody>
    </>
  );
}

/** 坐姿提踵：坐姿膝压垫，前脚掌踩台踮起（与站姿提踵分开）。 */
function SeatedCalfScene() {
  return (
    <>
      <Ground />
      <Seg eq x1={52} y1={96} x2={96} y2={96} />
      <Seg eq x1={60} y1={96} x2={60} y2={132} />
      <Seg eq x1={104} y1={124} x2={152} y2={124} />
      <Seg x1={74} y1={92} x2={74} y2={56} />
      <Head cx={74} cy={43} />
      <ArmSide sx={74} sy={56} ex={90} ey={76} wx={104} wy={86} />
      <Seg x1={74} y1={92} x2={112} y2={92} />
      <Seg eq x1={100} y1={84} x2={124} y2={84} />
      <G anim="a-bob-up">
        <Seg x1={112} y1={92} x2={114} y2={118} />
        <Seg x1={114} y1={118} x2={130} y2={124} />
      </G>
    </>
  );
}

/** 腿举机提踵：腿伸直前脚掌踩踏板下缘踮脚（与站姿提踵分开）。 */
function LegPressCalfScene() {
  return (
    <>
      <Ground />
      <Seg eq x1={34} y1={118} x2={66} y2={62} />
      <Seg x1={74} y1={96} x2={54} y2={72} />
      <Head cx={46} cy={60} />
      <ArmSide sx={54} sy={72} ex={66} ey={90} wx={76} wy={102} />
      <Seg x1={74} y1={96} x2={128} y2={84} />
      <Seg x1={74} y1={102} x2={126} y2={94} />
      <G anim="a-rot-neg14" origin="128px 84px">
        <Seg eq x1={138} y1={56} x2={146} y2={112} />
        <Seg x1={128} y1={84} x2={140} y2={96} />
      </G>
    </>
  );
}

/** 哥萨克深蹲：宽站距向一侧深蹲，另一腿伸直脚尖勾起。 */
function CossackScene() {
  return (
    <>
      <Ground />
      <G anim="a-sway-x">
        <Seg x1={100} y1={78} x2={100} y2={44} />
        <Seg x1={84} y1={46} x2={116} y2={46} />
        <Head cx={100} cy={31} />
        <ArmSide sx={84} sy={46} ex={78} ey={66} wx={92} wy={78} />
        <ArmSide sx={116} sy={46} ex={122} ey={66} wx={108} wy={78} />
        <Seg x1={100} y1={78} x2={72} y2={96} />
        <Seg x1={72} y1={96} x2={70} y2={130} />
        <Seg x1={70} y1={130} x2={58} y2={130} />
        <Seg x1={100} y1={78} x2={140} y2={112} />
        <Seg x1={140} y1={112} x2={154} y2={104} />
      </G>
    </>
  );
}

/** 牧师凳弯举：坐姿大臂贴斜垫，前臂弯起（与站姿弯举分开）。 */
function PreacherScene() {
  return (
    <>
      <Ground />
      <Seg eq x1={48} y1={100} x2={88} y2={100} />
      <Seg eq x1={58} y1={100} x2={58} y2={132} />
      <Seg eq x1={96} y1={108} x2={128} y2={66} />
      <Seg eq x1={112} y1={88} x2={112} y2={132} />
      <Seg x1={72} y1={96} x2={72} y2={58} />
      <Head cx={72} cy={45} />
      <Seg x1={72} y1={96} x2={96} y2={112} />
      <Seg x1={96} y1={112} x2={96} y2={130} />
      <Seg x1={74} y1={62} x2={108} y2={84} />
      <G anim="a-rot-neg78" origin="108px 84px">
        <Seg x1={108} y1={84} x2={134} y2={96} />
        <Bar x={138} y={98} len={44} />
      </G>
    </>
  );
}

/** 坐姿绳索划船：坐姿脚蹬踏板，绳索拉向腹部（与俯身划船分开）。 */
function SeatedRowScene() {
  return (
    <>
      <Ground />
      <Seg eq x1={44} y1={112} x2={96} y2={112} />
      <Seg eq x1={142} y1={88} x2={142} y2={126} />
      <circle className="plate" cx={156} cy={104} r={7} />
      <Seg x1={70} y1={108} x2={70} y2={66} />
      <Head cx={70} cy={53} />
      <Seg x1={70} y1={108} x2={112} y2={104} />
      <Seg x1={112} y1={104} x2={140} y2={112} />
      <G anim="a-row-uarm" origin="70px 70px">
        <Seg x1={70} y1={70} x2={100} y2={84} />
        <Seg x1={100} y1={84} x2={122} y2={94} />
        <Seg eq x1={122} y1={94} x2={150} y2={102} />
      </G>
    </>
  );
}

/** 胸托划船：胸贴斜垫坐姿，肘向后拉（与俯身划船分开）。 */
function ChestRowScene() {
  return (
    <>
      <Ground />
      <Seg eq x1={62} y1={104} x2={104} y2={104} />
      <Seg eq x1={72} y1={104} x2={72} y2={132} />
      <Seg eq x1={104} y1={104} x2={122} y2={58} />
      <Seg eq x1={114} y1={82} x2={114} y2={132} />
      <Seg x1={82} y1={100} x2={104} y2={116} />
      <Seg x1={104} y1={116} x2={104} y2={132} />
      <Seg x1={84} y1={98} x2={108} y2={66} />
      <Head cx={116} cy={54} />
      <G anim="a-rot42" origin="106px 70px">
        <Seg x1={106} y1={70} x2={128} y2={92} />
        <Seg x1={128} y1={92} x2={142} y2={80} />
        <Seg eq x1={136} y1={72} x2={148} y2={88} />
      </G>
    </>
  );
}


const SCENES: Record<MovementPattern, () => ReactNode> = {
  squat: SquatScene, hinge: HingeScene, press: PressScene, row: RowScene,
  pulldown: PulldownScene, overhead: OverheadScene, lateral: LateralScene,
  curl: CurlScene, pushdown: PushdownScene, legpress: LegpressScene,
  legext: LegextScene, legcurl: LegcurlScene, calf: CalfScene,
  core: CoreScene, fly: FlyScene, shrug: ShrugScene, carry: CarryScene,
  abduction: AbductionScene, kickback: KickbackScene,
  hipthrust: HipThrustScene, glutebridge: GluteBridgeScene,
  pushup: PushupScene, pullup: PullupScene, dip: DipScene,
  legcurlseated: LegCurlSeatedScene, revfly: RevFlyScene,
  facepull: FacePullScene, hyperext: HyperextScene, cablefly: CableFlyScene,
  frontraise: FrontRaiseScene, straightarm: StraightArmScene, nordic: NordicScene,
  clamshell: ClamshellScene, cableabduction: CableAbductionScene,
  cablecrunch: CableCrunchScene, legraise: LegRaiseScene, plank: PlankScene,
  deadbug: DeadBugScene, reversecrunch: ReverseCrunchScene,
  russiantwist: RussianTwistScene, sideplank: SidePlankScene,
  gripper: GripperScene, wristcurl: WristCurlScene,
  overheadext: OverheadExtScene, frenchpress: FrenchPressScene,
  tricepkickback: TricepKickbackScene, benchdip: BenchDipScene,
  pecdeck: PecDeckScene, revflymachine: RevFlyMachineScene,
  cablerearfly: CableRearFlyScene, seatedcalf: SeatedCalfScene,
  legpresscalf: LegPressCalfScene, cossack: CossackScene,
  preacher: PreacherScene, seatedrow: SeatedRowScene, chestrow: ChestRowScene,
};

export function ExerciseFigure({ pattern, label }: {
  pattern: MovementPattern; label: string;
}) {
  const Scene = SCENES[pattern];
  return (
    <svg className="exfig" viewBox="0 0 200 150" role="img"
      aria-label={`${label}动作演示`}>
      <Scene />
    </svg>
  );
}
