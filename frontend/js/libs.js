// Big libraries that only some screens need. Each loads the first time it is used, so the first page stays light.
(function () {
    const URLS = {
        xlsx: 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js', // reading an uploaded file
        chart: 'https://cdn.jsdelivr.net/npm/chart.js', // the pie on the result screen
        html2canvas: 'https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js' // sharing a question as a picture
    };
    const loading = {};

    window.loadLib = function (name) {
        if (!loading[name]) {
            loading[name] = new Promise((resolve, reject) => {
                const script = document.createElement('script');
                script.src = URLS[name];
                script.onload = () => resolve();
                script.onerror = () => {
                    delete loading[name]; // so the next use tries again
                    script.remove();
                    reject(new Error(`Could not load ${name}. Please check your internet connection.`));
                };
                document.head.appendChild(script);
            });
        }
        return loading[name];
    };
})();
