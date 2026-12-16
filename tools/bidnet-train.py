# Phase 5 of docs/expert-computer-plan.md: train the learned bid model on tools/bidnet-data.js labels.
#   python tools/bidnet-train.py <dir with train-*.jsonl and held.jsonl> <out.json> [--hidden 96] [--epochs 30]
# Net: 49 inputs (AI.bidNetFeatures with derived inputs; --raw keeps the first 38) -> hidden -> hidden -> 132 outputs: 11 average points per bid (/100) and
# 11 x 11 trick-distribution logits (bid b, tricks w). Loss: squared error on the points of every legal bid +
# cross entropy of each bid's trick distribution (only 0..cards counted). Weights are written as int16 with one
# scale per tensor, base64 (decoded by bidNetLoad in js/ai.js). Prints the held-out check the plan asks for:
# average points the net's bid loses against the study's own best bid, on the held-out hands.
import sys, json, glob, base64, os
import numpy as np
import torch
import torch.nn as nn

def load(files):
    X, V, D, M = [], [], [], []
    for f in files:
        with open(f) as fh:
            for line in fh:
                if not line.strip():
                    continue
                r = json.loads(line)
                c = r['c']
                v = np.zeros(11, np.float32); m = np.zeros(11, np.float32); d = np.zeros((11, 11), np.float32)
                for b in range(c + 1):
                    v[b] = r['v'][b] / 100.0; m[b] = 1
                    row = np.array(r['d'][b], np.float32)
                    d[b, :c + 1] = row / max(1.0, row.sum())
                X.append(r['x']); V.append(v); D.append(d); M.append(m)
    return (torch.tensor(np.array(X, np.float32)), torch.tensor(np.array(V)), torch.tensor(np.array(D)), torch.tensor(np.array(M)))

def main():
    a = sys.argv[1:]
    src, out = a[0], a[1]
    hid = int(a[a.index('--hidden') + 1]) if '--hidden' in a else 96
    epochs = int(a[a.index('--epochs') + 1]) if '--epochs' in a else 30
    torch.manual_seed(1)
    tr = load(sorted(glob.glob(os.path.join(src, '**', 'train-*.jsonl'), recursive=True)))
    he = load(sorted(glob.glob(os.path.join(src, '**', 'held*.jsonl'), recursive=True)))
    if '--raw' in a:  # ablation: without the derived inputs (first 38 features only)
        tr = (tr[0][:, :38],) + tr[1:]
        he = (he[0][:, :38],) + he[1:]
    print('train', tr[0].shape[0], 'held', he[0].shape[0], flush=True)
    F = tr[0].shape[1]
    net = nn.Sequential(nn.Linear(F, hid), nn.ReLU(), nn.Linear(hid, hid), nn.ReLU(), nn.Linear(hid, 11 + 121))
    opt = torch.optim.Adam(net.parameters(), lr=2e-3)
    sched = torch.optim.lr_scheduler.CosineAnnealingLR(opt, epochs)

    def losses(X, V, D, M):
        y = net(X)
        lv = (((y[:, :11] - V) ** 2) * M).sum() / M.sum()
        lg = y[:, 11:].reshape(-1, 11, 11)
        cards = M.sum(1).long() - 1  # hand size
        wmask = (torch.arange(11)[None, :] <= cards[:, None]).float()  # legal trick counts
        lg = lg.masked_fill(wmask[:, None, :] == 0, -1e9)
        ce = -(D * torch.log_softmax(lg, -1)).sum(-1)
        ld = (ce * M).sum() / M.sum()
        return lv, ld

    N = tr[0].shape[0]
    for ep in range(epochs):
        perm = torch.randperm(N)
        net.train()
        for i in range(0, N, 512):
            idx = perm[i:i + 512]
            lv, ld = losses(*(t[idx] for t in tr))
            loss = 20 * lv + ld
            opt.zero_grad(); loss.backward(); opt.step()
        sched.step()
        net.eval()
        with torch.no_grad():
            lv, ld = losses(*he)
        print(f'epoch {ep + 1} held: points rmse {100 * lv.sqrt().item():.2f}, dist ce {ld.item():.4f}', flush=True)

    with torch.no_grad():
        X, V, D, M = he
        y = net(X)[:, :11] * 100
        y = y.masked_fill(M == 0, -1e9)
        vb = (V * 100).masked_fill(M == 0, -1e9)
        nb = y.argmax(1); sb = vb.argmax(1)
        loss = (vb.gather(1, sb[:, None]) - vb.gather(1, nb[:, None])).squeeze(1)
        print(f'held-out: net bid = study bid {100 * (nb == sb).float().mean().item():.1f}%, '
              f'points lost a round {loss.mean().item():.3f}')

    layers = []
    for m in net:
        if isinstance(m, nn.Linear):
            ent = {'nin': m.in_features, 'nout': m.out_features}
            for k, t in (('W', m.weight), ('b', m.bias)):
                arr = t.detach().numpy().astype(np.float64).ravel()
                s = float(np.abs(arr).max()) / 32767 or 1.0
                q = np.round(arr / s).astype('<i2')
                ent[k] = base64.b64encode(q.tobytes()).decode()
                ent[k + 's'] = s
            layers.append(ent)
    with open(out, 'w') as fh:
        json.dump({'f': F, 'hidden': hid, 'layers': layers}, fh, separators=(',', ':'))
    print('wrote', out, os.path.getsize(out), 'bytes')

if __name__ == '__main__':
    main()
