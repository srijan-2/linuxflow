// SPDX-License-Identifier: GPL-2.0-or-later
// A small calculator for the command palette: recursive descent, no eval, no Function. No Shell imports.
//   numbers 1,5 or 1.5 · + - * / % ^ · parentheses · unary minus · 50% · 100 + 10% · functions with ; between arguments
// calculate(text) -> {value, text} when text is a calculation worth showing, else null (also for 1/0 and the like).

const MAX_LENGTH = 200;
const MAX_DEPTH = 40;
const FUNCTIONS = {
    sqrt: Math.sqrt, abs: Math.abs, sin: Math.sin, cos: Math.cos, tan: Math.tan, ln: Math.log, log: Math.log10,
    exp: Math.exp, round: Math.round, floor: Math.floor, ceil: Math.ceil, min: Math.min, max: Math.max,
};
const CONSTANTS = {pi: Math.PI, e: Math.E};
const SIGNS = {'×': '*', '÷': '/', '−': '-'};

function tokenize(text) {
    const tokens = [];
    const re = /\s*(?:(\d+(?:[.,]\d+)?|[.,]\d+)|([a-z]+)|([-+*/%^();×÷−]))/giy;
    let end = 0;
    for (let m; (m = re.exec(text));) {
        end = re.lastIndex;
        if (m[1] !== undefined)
            tokens.push({n: Number(m[1].replace(',', '.'))});
        else if (m[2])
            tokens.push({id: m[2].toLowerCase()});
        else
            tokens.push({op: SIGNS[m[3]] ?? m[3]});
    }
    if (text.slice(end).trim())
        throw new Error('unexpected character');
    return tokens;
}

class Parser {
    constructor(tokens) {
        this.t = tokens;
        this.i = 0;
        this.depth = 0;
        this.calls = false; // whether there was an operator or function: a bare number is not a calculation
    }

    peek() { return this.t[this.i]; }
    isOp(op) { return this.peek()?.op === op; }
    take(op) { return this.isOp(op) && ++this.i; }

    expect(op) {
        if (!this.take(op))
            throw new Error(`expected ${op}`);
    }

    parse() {
        const v = this.sum();
        if (this.i < this.t.length)
            throw new Error('unexpected input');
        return v;
    }

    // a + b% is a plus a percent of a
    sum() {
        let v = this.product();
        for (let op; (op = this.isOp('+') ? '+' : this.isOp('-') ? '-' : null);) {
            this.i++;
            this.calls = true;
            const at = this.i;
            const r = this.product();
            const percent = this.i - at === 2 && this.t[at].n !== undefined && this.t[at + 1].op === '%';
            v = op === '+' ? v + (percent ? v * r : r) : v - (percent ? v * r : r);
        }
        return v;
    }

    product() {
        let v = this.unary();
        for (;;) {
            const op = this.peek()?.op;
            if (op === '*' || op === '/' || (op === '%' && this.startsOperand(this.t[this.i + 1]))) {
                this.i++;
                this.calls = true;
                const r = this.unary();
                if (op === '*')
                    v *= r;
                else if (!r)
                    throw new Error('division by zero');
                else
                    v = op === '/' ? v / r : v % r;
            } else {
                return v;
            }
        }
    }

    startsOperand(t) {
        return !!t && (t.n !== undefined || t.id !== undefined || t.op === '(' || t.op === '-' || t.op === '+');
    }

    unary() {
        if (this.take('-')) {
            this.calls = true;
            return -this.unary();
        }
        this.take('+');
        return this.power();
    }

    power() {
        const base = this.postfix();
        if (!this.take('^'))
            return base;
        this.calls = true;
        const exponent = this.unary(); // right to left: 2^3^2 = 2^9, 2^-1 = 0.5
        return base ** exponent;
    }

    postfix() {
        let v = this.primary();
        while (this.isOp('%') && !this.startsOperand(this.t[this.i + 1])) {
            this.i++;
            this.calls = true;
            v /= 100;
        }
        return v;
    }

    primary() {
        if (++this.depth > MAX_DEPTH)
            throw new Error('too deep');
        const t = this.t[this.i++];
        let v;
        if (!t) {
            throw new Error('unfinished');
        } else if (t.n !== undefined) {
            v = t.n;
        } else if (t.op === '(') {
            v = this.sum();
            this.expect(')');
        } else if (t.id in CONSTANTS) {
            v = CONSTANTS[t.id];
        } else if (t.id in FUNCTIONS) {
            this.calls = true;
            this.expect('(');
            const args = [this.sum()];
            while (this.take(';') && args.length < 8)
                args.push(this.sum());
            this.expect(')');
            v = FUNCTIONS[t.id](...args);
        } else {
            throw new Error('unexpected token');
        }
        this.depth--;
        return v;
    }
}

export function format(value) {
    if (Number.isInteger(value) && Math.abs(value) < 1e15)
        return String(value);
    return String(Number(value.toPrecision(12)));
}

export function calculate(text) {
    text = text.trim();
    const forced = text.startsWith('=');
    if (forced)
        text = text.slice(1);
    if (!text.trim() || text.length > MAX_LENGTH)
        return null;
    try {
        const parser = new Parser(tokenize(text));
        const value = parser.parse();
        if (!Number.isFinite(value) || (!parser.calls && !forced))
            return null;
        return {value, text: format(Object.is(value, -0) ? 0 : value)};
    } catch (e) {
        return null;
    }
}
