# -*- coding: utf-8 -*-
"""
CSL-Clinic 500 条公开测试样本 · 词表与诉求统计

用法：
  1. 从 HuggingFace 下载 test/metadata.csv 放到本目录（或改下面的 PATH）
     https://huggingface.co/datasets/rzhao/CSL-Clinic/resolve/main/test/metadata.csv
  2. python csl-stats.py

输出即《词表设计说明.md》第三、四节的原始数据。
"""
import csv
import os
import collections

PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'metadata.csv')
if not os.path.exists(PATH):
    PATH = os.path.join(os.environ.get('TEMP', '.'), 'csl_clinic_test.csv')

rows = []
with open(PATH, encoding='utf-8-sig', newline='') as f:
    for r in csv.DictReader(f):
        rows.append(r)

print('样本数:', len(rows))

# ── 词频
tok = collections.Counter()
for r in rows:
    for w in r['gloss'].split():
        tok[w] += 1

print('gloss 总词次:', sum(tok.values()), ' 词表大小:', len(tok))
print('平均每句词数: %.1f' % (sum(tok.values()) / max(len(rows), 1)))

print('\n=== Top 60 ===')
for w, c in tok.most_common(60):
    print('%s\t%d' % (w, c))

# ── 诉求分类
INTENTS = {
    '挂哪个科': ['挂科', '科'],
    '疼/症状描述': ['疼', '痛', '痒', '酸', '胀', '头晕', '发烧', '咳', '痰', '恶心', '吐', '腹泻', '便秘'],
    '用药': ['药', '服用', '剂量', '副作用', '说明书'],
    '检查/报告': ['检查', '化验', '报告', '片', 'B超', 'CT', '穿刺', '活检'],
    '费用': ['钱', '费用', '多少', '医保', '报销'],
    '住院/手术': ['住院', '手术', '切除', '术后', '出院', '转院'],
    '时间/多久': ['久', '几', '天', '周', '月', '年', '什么时候'],
    '治疗/方案': ['治疗', '方案', '恢复', '严重', '正常', '影响'],
    '数字': ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十', '两', '半', '度'],
}

print('\n=== 诉求分布 ===')
for name, kws in INTENTS.items():
    hit = sum(1 for r in rows if any(k in r['text'] for k in kws))
    print('%s\t%d\t%.0f%%' % (name, hit, hit / len(rows) * 100))

# ── 高频实词
STOP = set('是 的 了 我 你 他 她 这 那 有 没有 不 在 和 也 都 就 会 要 能 可以 什么 怎么 如何 吗 呢 问 请 好'.split())
print('\n=== Top 40 实词 ===')
n = 0
for w, c in tok.most_common():
    if w in STOP:
        continue
    print('%s\t%d' % (w, c))
    n += 1
    if n >= 40:
        break

print('\n=== 真实语料样例 ===')
for r in rows:
    t = r['text']
    if len(t) < 30 and any(k in t for k in ['挂什么科', '几楼', '多少钱']):
        print('-', t)
