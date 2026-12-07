"""Reproduce and accurately label the two-AI-rater real-PDF pilot.

This is an AI-assisted failure analysis, NOT a human gold standard. The script
checks both locked SQLite snapshots and physical PDF anchors before writing
the report; its numeric values may not be presented as human-validated
accuracy. It does not mutate the application baseline or the rater files.
"""
import hashlib
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tests"))
from method_matrix_eval import (
    compare_raters, verify_blind_lock, verify_pdf_gold_anchors,
    verify_source_snapshots,
)

LABELS = ROOT / "tests" / "human_eval"
PILOT = ROOT / "outputs" / "real-paper-pilot"


def load(rater):
    path = LABELS / f"pilot_rater_{rater}_candidate.json"
    gold_path = LABELS / f"pilot_rater_{rater}_gold.json"
    lock = PILOT / rater / "locked-reveal.json"
    db = PILOT / rater / "pilot.sqlite3"
    dataset = json.loads(path.read_text(encoding="utf-8"))
    locked = json.loads(lock.read_text(encoding="utf-8"))
    if (dataset.get("machine_generated") is not True
        or dataset.get("not_human_ground_truth") is not True
        or dataset.get("blinded_gold") is not True
        or hashlib.sha256(gold_path.read_bytes()).hexdigest()
           != locked["metadata"]["gold_sha256_before_reveal"]):
        raise ValueError(f"{rater}: 缺少 AI 标签声明或先验金标文件已变化")
    if dataset.get("blind_comparison_id") != locked["metadata"]["session"]:
        raise ValueError(f"{rater}: 盲标任务 ID 与服务端锁定记录不一致")
    verify_source_snapshots(dataset, db)
    verify_blind_lock(dataset, db)
    checks = verify_pdf_gold_anchors(dataset, db)
    if checks["pdf_sha256"] != locked["metadata"]["paper_pdf_sha256"]:
        raise ValueError(f"{rater}: 真实 PDF 文件哈希与先验锁定时不一致")
    return dataset, checks, hashlib.sha256(path.read_bytes()).hexdigest()


def write_report():
    a, a_check, a_sha = load("a")
    b, b_check, b_sha = load("b")
    comparison = compare_raters(a, b)
    scores = comparison["per_reviewer"]
    if scores[0]["candidates"] != 22 or scores[1]["candidates"] != 22:
        raise ValueError("候选数已变：需重新冻结预注册基线并更新报告")
    agreements = comparison["candidate_comparable"] - len([
        row for row in comparison["conflicts"] if row["kind"] == "candidate"
    ])
    if not isinstance(a.get("failure_cases"), list) or not isinstance(
        b.get("failure_cases"), list
    ):
        raise ValueError("缺少真实 PDF 失效案例")
    reasons = [
        ("Transformer: 实验结果有但检索为空",
         "1706.03762v7.pdf / 物理 p.8", "BLEU 28.4 属整机模型，不证明层归一化独立效果。"),
        ("LayerNorm: 把 BN 背景知识当作 LN 输入",
         "1607.06450v1.pdf / 物理 p.2 / chunk 2518",
         "两名 AI 均指出这条误命中；原 PDF 与候选所在页可复核。"),
        ("训练目标候选偏向成本或配置",
         "1706.03762v7.pdf / 物理 p.8 / chunk 76",
         "FLOPs/训练成本不能等同训练损失或任务目标。"),
        ("LayerNorm 局限句跨分块断裂",
         "1607.06450v1.pdf / 物理 p.10 / chunk 2557",
         "后半句缺少先验语境；是否允许邻块联合证据需人类先定规则。"),
    ]
    conflicts = "\n".join(
        f"- `{row['dimension']}` / `{row['paper_id']}` / chunk `{row['chunk_id']}`"
        f" / PDF p.{row['page_no']}: A={row['first']}，B={row['second']}。"
        for row in comparison["conflicts"] if row["kind"] == "candidate"
    )
    rows = "\n".join(
        f"| {title} | {reference} | {note} |" for title, reference, note in reasons
    )
    text = f"""# 两篇真实论文、三位 AI 代理的先验锁定试点（非人类金标准）

> **性质：这是可复核的 AI 辅助失败分析，绝不是两名人类双盲评测或可信语义正确率。**
> 论文/题目样本小、领域相关、由开发阶段选定，不可推广；第三位裁读者亦为 AI。

## 固定题目与来源

题目：`{a['question']}`；论文 `1706.03762v7.pdf`（15 物理页）和
`1607.06450v1.pdf`（14 物理页）；六维 12 格、每格最多两个候选。源 PDF
SHA-256：Transformer `{a_check['pdf_sha256']['e9f351c7565142']}`；
LayerNorm `{a_check['pdf_sha256']['4f53aa8ccd0843']}`。

两位 AI 代理先**分别阅读全部 29 物理页**、独立写先验 PDF 页码短语，再写入
两个隔离 SQLite 并由服务端锁定，随后分别才揭示固定的 22 个词面候选。
已对两份导出核验 `blind_lock_verified=true`、所有候选索引哈希与原 PDF
阳性锚点页（A {a_check['checked_positive_cells']}、B
{b_check['checked_positive_cells']}）；只证明来源可定位，**不证明判断语义正确**。
原候选导出 SHA-256：A `{a_sha}`；B `{b_sha}`。

## 探索性数字（不可在答辩中说成模型语义正确率）

| 指标 | A 代理 | B 代理 | 含义 |
|---|---:|---:|---|
| 候选标签 | {scores[0]['labeled_relevant']} 相关 / {scores[0]['labeled_irrelevant']} 无关 | {scores[1]['labeled_relevant']} 相关 / {scores[1]['labeled_irrelevant']} 无关 / {scores[1]['unresolved_candidates']} 不确定 | 两名 AI 对同 22 条词面候选的主观判断 |
| 候选精确率 | {scores[0]['labeled_relevant']}/{scores[0]['candidates']} = {scores[0]['candidate_precision']:.1%}（AI 试点） | **不报告**：B 有未决项 | 不等同语义理解准确率 |
| 阳性格 top-2 覆盖 | 8/12 = {scores[0]['positive_cell_coverage']:.1%}（AI 试点） | **不报告**：B 未全标 | 全文有线索，不代表找到所需语义证据 |
| 无候选格 | {scores[0]['cells_with_no_candidate']} | {scores[1]['cells_with_no_candidate']} | 非“论文没讨论” |

先验有/无标签 12/12 相同（都标 present），**原始一致率不是正确率**；
候选确定性标签 {agreements}/{comparison['candidate_comparable']} 相同
= {comparison['candidate_agreement']:.1%}，{len(comparison['conflicts'])} 条明确冲突，
另有 1 条 A=无关/B=不确定；9 格阳性来源页/短语不同。
尽管第三位 AI 已逐个核读冲突并给出**暂定意见**，仍需真正人类按冻结的维度
定义复核，尤其两篇论文 `objective` 是“任务目标”还是严格训练损失存在争议。
**不得据此宣布最终准确率。**

### 明确冲突（A / B）

{conflicts}

## PDF 可核查的失效模式

| 类型 | 来源定位 | 为什么值得重做 |
|---|---|---|
{rows}

完整逐格标注与更多失败例子见 `pilot_rater_a_candidate.json`、
`pilot_rater_b_candidate.json`；机器争议裁读见 `PILOT_ADJUDICATION.md`，
方法审计见 `PILOT_AUDIT.md`。论文短引文只用于定位，不代替原 PDF 阅读。

## 进入正式国赛材料前仍必须完成

1. 找**至少两位真人**独立先验盲标，同题不同论文/问题分层抽样，记录是否已见过候选；
   第三名真人裁决且预先定义 `objective` 是否含任务目标/损失、实验设置是否计入依据。
2. 只在**独立封存的测试论文**上报告正式指标（分子/分母、不确定项、跨 PDF/OCR 误差），
   而非在看过本试点错误后调提示词再用同样两篇刷分。
3. 区分 PDF 字面锚点、词面候选 top-2 覆盖、模型生成解释忠实度、
   新颖性查新；当前只评第一/第二项，**没有验证旧想法是否已解决**。

复现（从 `research_agent_mvp` 执行）：

```powershell
python tests/method_matrix_eval.py tests/human_eval/pilot_rater_a_candidate.json tests/human_eval/pilot_rater_b_candidate.json --database outputs/real-paper-pilot/a/pilot.sqlite3 outputs/real-paper-pilot/b/pilot.sqlite3 --verify-pdf
```

`outputs/real-paper-pilot/` 在 `.gitignore` 下，是本机隔离库；对外发布时仅
在合法权限下共享脱敏标签、PDF SHA-256、论文公开版本和复现脚本，不发布
原 PDF、数据库或任何私密 API 凭据。
"""
    target = LABELS / "PILOT_RESULTS.md"
    target.write_text(text, encoding="utf-8")
    print(json.dumps({
        "report": str(target), "labeled": 22, "same_definite": agreements,
        "comparable": comparison["candidate_comparable"],
        "machine_generated": True, "human_gold_standard": False,
    }, ensure_ascii=False))


if __name__ == "__main__":
    write_report()
