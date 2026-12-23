import sys

def main():
    data = sys.stdin.buffer.read().split()
    total = sum(n * n for n in map(int, data) if n % 2 == 0)
    sys.stdout.write(str(total) + "\n")

main()
