(function () {
  function makeSocket() {
    var handlers = {};
    return {
      id: 'demo',
      connected: true,
      on: function (event, callback) {
        handlers[event] = handlers[event] || [];
        handlers[event].push(callback);
      },
      emit: function () {},
      disconnect: function () {},
      close: function () {}
    };
  }
  window.io = function () {
    return makeSocket();
  };
})();
