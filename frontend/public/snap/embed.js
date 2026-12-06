(function () {
  var btn = document.getElementById('kitapay-pay-btn');
  if (!btn) return;
  btn.addEventListener('click', function () {
    var clientId = btn.getAttribute('data-client-id') || '';
    var amount = btn.getAttribute('data-amount') || '50000';
    var url = 'https://kitapay.rinzgroup.web.id/checkout?merchantId=' + encodeURIComponent(clientId) + '&amount=' + encodeURIComponent(amount);
    window.open(url, '_blank', 'noopener,noreferrer');
  });
})();

