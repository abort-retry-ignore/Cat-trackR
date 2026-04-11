'use strict';

const https = require('https');

const REQUEST_TIMEOUT = 120000;

class SurepetApi {
    constructor(config, log = console) {
        this.config = config;
        this.log = log;
    }

    doLoginAndGetAuthToken() {
        return this.doLoginAndGetAuthTokenForHostAndUsernameAndPassword(
            this.config.api_host,
            this.config.username,
            this.config.password,
        );
    }

    doLoginAndGetAuthTokenForHostAndUsernameAndPassword(host, username, password) {
        return new Promise((resolve, reject) => {
            if (!host) return reject(new Error('No host provided.'));
            if (!username) return reject(new Error('No username provided.'));
            if (!password) return reject(new Error('No password provided.'));

            const postData = JSON.stringify(this.buildLoginJsonData(username, password));
            const options = this.buildOptionsForHostAndPathAndMethod(host, '/api/auth/login', 'POST', '');
            this.log.debug?.(`login with json: ${this.replacePassword(postData)}`);
            this.httpsRequest(options, postData)
                .then(result => {
                    if (!result?.data?.token) {
                        return reject(new Error('login failed. possible wrong login or pwd?'));
                    }
                    resolve(result.data.token);
                })
                .catch(reject);
        });
    }

    getHouseholds(authToken) {
        return this.simpleGet('/api/household', authToken, 'getting households failed.');
    }

    getPets(authToken) {
        return this.simpleGet('/api/pet', authToken, 'getting pets failed.');
    }

    getDevicesForHousehold(authToken, householdId) {
        return this.simpleGet(`/api/device?householdid=${householdId}`, authToken, 'getting devices failed.');
    }

    getHistoryForHousehold(authToken, householdId, page = 1, pageSize = 25) {
        return this.simpleGet(
            `/api/timeline/household/${householdId}?page=${page}&page_size=${pageSize}`,
            authToken,
            'getting history failed.',
        );
    }

    getReportForPet(authToken, householdId, petId) {
        return new Promise((resolve, reject) => {
            const now = new Date();
            const from = this.getReportFromDate(now);
            const to = this.getReportToDate(now);
            const path = `/api/v2/report/household/${householdId}/pet/${petId}/aggregate?from=${from}&to=${to}`;
            const options = this.buildOptions(path, 'GET', authToken);
            this.httpsRequest(options, '')
                .then(result => {
                    if (!result?.data) {
                        return reject(new Error('getting pet reports failed.'));
                    }
                    resolve(result.data);
                })
                .catch(reject);
        });
    }

    setLockModeForFlap(authToken, deviceId, lockMode) {
        return this.simpleWrite(`/api/device/${deviceId}/control`, authToken, { locking: lockMode });
    }

    setLocationForPet(authToken, petId, location) {
        return this.simpleWrite(`/api/pet/${petId}/position`, authToken, {
            where: location,
            since: this.getDateFormattedAsISOWithTimezone(new Date()),
        }, 'POST');
    }

    setCurfewForFlap(authToken, deviceId, curfew) {
        return this.simpleWrite(`/api/device/${deviceId}/control/async`, authToken, { curfew });
    }

    simpleGet(path, authToken, errorText) {
        return new Promise((resolve, reject) => {
            const options = this.buildOptions(path, 'GET', authToken);
            this.httpsRequest(options, '')
                .then(result => {
                    if (!result?.data) {
                        return reject(new Error(errorText));
                    }
                    resolve(result.data);
                })
                .catch(reject);
        });
    }

    simpleWrite(path, authToken, payload, method = 'PUT') {
        return new Promise((resolve, reject) => {
            const postData = JSON.stringify(payload);
            const options = this.buildOptions(path, method, authToken);
            this.httpsRequest(options, postData)
                .then(resolve)
                .catch(reject);
        });
    }

    buildOptions(path, method, authToken) {
        return this.buildOptionsForHostAndPathAndMethod(this.config.api_host, path, method, authToken);
    }

    buildOptionsForHostAndPathAndMethod(host, path, method, authToken) {
        const options = {
            hostname: host,
            port: 443,
            path,
            method,
            timeout: REQUEST_TIMEOUT,
            headers: {
                Accept: 'application/json, text/plain, */*',
                'Cache-Control': 'no-cache',
                'Content-Type': 'application/json;charset=utf-8',
                Host: host,
                Origin: 'https://production.surehub.io',
                Pragma: 'no-cache',
                Referer: 'https://production.surehub.io/',
                'spc-client-type': 'react',
                'User-Agent': 'ioBroker/7.0',
            },
        };

        if (authToken) {
            options.headers.Authorization = `Bearer ${authToken}`;
        }

        return options;
    }

    buildLoginJsonData(username, password) {
        return {
            email_address: username,
            password,
            device_id: '1050547954',
        };
    }

    httpsRequest(options, postData) {
        return new Promise((resolve, reject) => {
            const path = options.path.split('?')[0];
            this.log.silly?.(`doing https request to '${path}'`);
            const req = https.request(options, res => {
                if (res.statusCode && (res.statusCode < 200 || res.statusCode >= 300)) {
                    this.log.debug?.(`Request (${path}) returned status code ${res.statusCode}.`);
                    return reject(new Error(`Request returned status code ${res.statusCode}.`));
                }
                const data = [];
                res.on('data', chunk => data.push(chunk));
                res.on('end', () => {
                    try {
                        resolve(JSON.parse(data.join('')));
                    } catch (err) {
                        this.log.debug?.(`Response (${path}) error.`);
                        reject(new Error(`Response error: '${err}'.`));
                    }
                });
                res.on('error', err => {
                    this.log.debug?.(`Response (${path}) error.`);
                    reject(new Error(`Response error: '${err}'.`));
                });
            });

            req.on('error', err => {
                this.log.debug?.(`Request (${path}) error.`);
                reject(new Error(`Request error: '${err}'.`));
            });

            req.on('timeout', () => {
                req.destroy();
                this.log.debug?.(`Request (${path}) timeout.`);
                reject(new Error('Request timeout.'));
            });

            req.write(postData);
            req.end();
        });
    }

    replacePassword(jsonString) {
        const json = JSON.parse(jsonString);
        json.password = '******';
        return JSON.stringify(json);
    }

    getReportFromDate(date) {
        const from = new Date(date.toDateString());
        from.setDate(from.getDate() - 7);
        return from.toISOString();
    }

    getReportToDate(date) {
        const to = new Date(date.toDateString());
        to.setDate(to.getDate() + 1);
        return to.toISOString();
    }

    getDateFormattedAsISOWithTimezone(date) {
        const offset = -date.getTimezoneOffset();
        const sign = offset >= 0 ? '+' : '-';
        const absOffset = Math.abs(offset);
        const offsetHours = String(Math.floor(absOffset / 60)).padStart(2, '0');
        const offsetMinutes = String(absOffset % 60).padStart(2, '0');

        return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
            date.getDate(),
        ).padStart(2, '0')}T${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(
            2,
            '0',
        )}:${String(date.getSeconds()).padStart(2, '0')}${sign}${offsetHours}:${offsetMinutes}`;
    }
}

module.exports = SurepetApi;
