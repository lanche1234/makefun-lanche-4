# -*- coding: utf-8 -*-
# 自测脚本：直接以子进程方式运行 main.py，喂各种边界输入
import subprocess, sys, random, time

MAIN = r"E:\DSH-workspace\_work\entries\u-hazel-marten-61-8892-first-to-pass-even-square-sum-778c793c\main.py"
PY = sys.executable

def run(inp: str) -> str:
    p = subprocess.run([PY, MAIN], input=inp.encode(), stdout=subprocess.PIPE)
    return p.stdout.decode().strip()

cases = [
    # (输入, 期望输出, 说明)
    ("1 2 3 4 5 6", "56", "普通混合：2^2+4^2+6^2=56"),
    ("-2 -3 4", "20", "负偶数平方：4+16=20"),
    ("1 3 5 7", "0", "全奇数"),
    ("", "0", "空输入"),
    ("   \n", "0", "纯空白行"),
    ("8", "64", "单个偶数"),
    ("007 010 3", "100", "前导零：007=7 奇数忽略，10^2=100"),
    ("0", "0", "单独的 0"),
    (str(10**50) + " " + "3", str(10**100), "10^50 级极大偶数"),
    ("2 2 2", "12", "重复偶数"),
    ("2 4\n", "20", "尾部换行"),
    ("  6   10  ", "136", "多余空白"),
]

fails = 0
for inp, want, desc in cases:
    got = run(inp)
    ok = got == want
    if not ok:
        fails += 1
    print(("PASS" if ok else "FAIL"), desc, "| got:", got[:40], "| want:", want[:40])

# 随机对拍：与独立参考实现对比
random.seed(7)
for t in range(20):
    nums = [random.randint(-10**9, 10**9) for _ in range(random.randint(1, 500))]
    inp = " ".join(map(str, nums))
    want = str(sum(x * x for x in nums if x % 2 == 0))
    got = run(inp)
    if got != want:
        fails += 1
        print("FAIL 随机对拍", t, inp[:60])
print("随机对拍 20 组完成")

# 性能：几十万个数
N = 500000
nums = [random.randint(-10**6, 10**6) for _ in range(N)]
inp = " ".join(map(str, nums))
want = str(sum(x * x for x in nums if x % 2 == 0))
t0 = time.perf_counter()
got = run(inp)
dt = time.perf_counter() - t0
ok = got == want
if not ok:
    fails += 1
print(("PASS" if ok else "FAIL"), f"性能 {N} 个数, 耗时 {dt:.2f}s")

# 极大多位数 + 大量混合
big = " ".join(str(random.randint(10**49, 10**50)) for _ in range(2000))
nums2 = [int(x) for x in big.split()] + nums
inp2 = big + " " + inp
want2 = str(sum(x * x for x in nums2 if x % 2 == 0))
t0 = time.perf_counter()
got2 = run(inp2)
dt = time.perf_counter() - t0
ok = got2 == want2
if not ok:
    fails += 1
print(("PASS" if ok else "FAIL"), f"极大数(2000个50位) + {N}个数混合, 耗时 {dt:.2f}s")

print("总失败数:", fails)
sys.exit(1 if fails else 0)
